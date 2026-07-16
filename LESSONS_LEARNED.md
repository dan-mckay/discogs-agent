# LESSONS_LEARNED.md

Dated log of failures and unexpected behavior as they happen. Not curated
after the fact.

---

## 2026-07-11 — Day 1: malformed tool_result is not validated, model silently substitutes its own answer

**Setup:** `src/loop.ts`, one calculator tool. Prompt: "What is 47 times 12,
then add 8?" Hardcoded both `tool_result` contents to the string
`"NO CALCULATIONS FROM ME!"` instead of the real values (564, then 572).

**Observed:**

1. Model calls `calculator(multiply, 47, 12)`. Result returned: garbage string.
2. Model calls `calculator(add, 564, 8)` — 564 was never in any tool_result.
   Model computed 47*12 itself and used that.
3. Second tool_result also garbage.
4. Final answer (`stop_reason: end_turn`): "572." Correct, but derived
   entirely from the model's own arithmetic, not the tool output.

No API-level validation of tool_result content — the Messages API accepts
any string. No refusal, no error, no indication in the response that
anything was wrong.

**Implication:** this only produced a correct answer because arithmetic is
self-checkable by the model. A Discogs lookup has no such fallback — if the
tool returns malformed or wrong data, there's no independent ground truth for
the model to fall back on, so a broken tool call could produce a confident,
fabricated answer with no visible failure signal. Needs tool_result schema
validation (Zod) and an explicit "no ground truth available" failure mode
(Day 3).

---

## 2026-07-14 — Day 2: `get_price_suggestions` 404s even with currency set — seller settings need more than one field

**Setup:** `src/tools/executors.ts` + `src/loop.ts`, real Discogs API, easy
case ("The Wolfe Tones - Let The People Sing"). Model correctly identified
the release (2050965) and called `get_price_suggestions` as designed.

**Observed:** 404 both runs — `"You must fill out your seller settings
first."` Filled in the Discogs account's Listing Currency between runs;
error persisted unchanged. Discogs' seller settings apparently require more
than currency (shipping/payment fields, per forum reports) before the
`price_suggestions` endpoint accepts a request — undocumented in the
official API docs, only surfaced by other developers hitting the same wall.

**What worked well:** the model didn't stall or crash on the failure. With
`is_error: true` on the tool_result, it read the Discogs error message,
abandoned the price_suggestions path, and derived a reasonable VG+ estimate
from marketplace listing prices and community have/want stats already
available in the `get_release` response instead — same final answer quality
both runs, degrading gracefully on a real, unfixed external failure.

**Implication:** validates the design decision to surface `is_error` +
message to the model rather than swallowing it (see DECISIONS.md) — this is
exactly the failure mode that decision was made for, observed on the first
real run, unprompted. Account-level fix still open; not a code bug.

---

## 2026-07-16 — Day 3: `get_price_suggestions` 404 still open, hardening doesn't interfere

**Setup:** `src/loop.ts` post-hardening (Zod validation, 429 backoff, max-
iterations cap, duplicate-call detection). Prompt: "Van Morrison, Astral
Weeks, US 1968 original."

**Observed:** Correctly identified release 3536289. `get_price_suggestions`
still 404s with the same Day 2 seller-settings error — confirmed still open
via a direct API call, unrelated to any code change. Model read the
`is_error` result, didn't retry (nothing to retry, retrying wouldn't
change a 404), and fell back to `get_release`'s marketplace stats for a
price estimate, same as Day 2.

**Implication:** the new hardening doesn't fight the existing error-recovery
behavior — no duplicate-call false positive, no wasted retry against a
non-retryable error.

---

## 2026-07-16 — Day 3 follow-up: 429 backoff works per-request, but a real burst still loses a third of requests

**Setup:** `scripts/rate-limit-storm.ts`, fired directly against
`src/discogs/client.ts` (no agent loop involved — isolating the retry logic
itself). 90 concurrent `searchReleases` calls, well over the 60 req/min
authenticated limit, added a `console.error` on each 429 to see the backoff
happen instead of assuming it from the code.

**Observed:** 60/90 requests eventually succeeded, 30/90 failed with
`exhausted retries` after all 5 attempts, total run 36s. The log showed why:
every in-flight request backs off independently, so after a 429 all of them
wake up and retry in roughly the same window, collide with the rate limit
again together, and back off together — visible as synchronized waves in
the log (all retry-1 landing ~1-2s, all retry-2 ~2-3s, retry-3 ~4-5s, retry-4
~8-9s, retry-5 ~16-17s). The `Math.random() * 1000` jitter spreads requests
by at most 1s, which isn't enough to desync a burst this size across only 5
retries — the requests that started the furthest behind in the queue never
catch up before hitting the cap.

**Implication:** the backoff logic is correct in isolation — it waits, it
respects `Retry-After`, it doesn't crash — but it's a per-request retry, not
a system-level rate limiter. It assumes it's the only thing calling the API.
A burst of concurrent tool calls (e.g. several `Promise.all`'d tool
executions in one agent turn) breaks that assumption and produces permanent
failures for the requests queued behind the front of the pack, not just
extra latency. A shared limiter (token bucket / request queue ahead of
`discogsGet`, capping concurrency below 60/min) would fix this; not
implemented — the agent's own tool-call pattern doesn't currently fire 90
concurrent requests, so this is a known gap rather than an active bug, worth
naming honestly rather than claiming the storm was "survived cleanly."

---

## 2026-07-16 — Day 4: nightmare case hits 40.7k input tokens by turn 4 — the blowup is cumulative re-transmission, not a single big response

**Setup:** `src/loop.ts` post-Day-3 hardening, `response.usage` logged per
iteration. Prompt: "Dark Side of the Moon, UK pressing, solid blue triangle"
— a master with hundreds of pressings, chosen to force a large
`get_master_versions` call.

**Observed — BEFORE (no context management):**

| Turn | input_tokens | Δ from prior turn |
|---|---|---|
| 1 | 1,374 | — |
| 2 | 7,603 | +6,229 |
| 3 | 22,779 | +15,176 |
| 4 | 40,703 | +17,924 |

Correct release identified (1873013, UK 1st pressing, Harvest SHVL 804) on
turn 4. The usage log captured tokens but not which tool was called each
turn, so the two large deltas can't be attributed precisely to
`get_master_versions` vs `get_release` after the fact — logging tool name
alongside usage is a gap to fix before the next measurement, not just the
token count.

**Implication:** the Messages API is stateless — every request resends the
full `messages` array, so a large `tool_result` isn't paid for once, it's
re-transmitted and re-billed on every subsequent turn until something
removes it from history. That's why deltas grow rather than plateau: turn 4
pays for turn 2's and turn 3's results as well as its own. This reframes the
Day 4 fix — it's not only "make one API response smaller," it's "control
what stays resident in `messages` across turns" (trim tool-result payloads,
force pagination/filtering so a full versions dump can't happen in one
shot, and prune stale results once superseded).

**Observed — AFTER lever #1 (`get_master_versions` capped at 50/page, refuses
and nudges toward `country`/`format` when the total exceeds that with no
filter given):**

| Turn | input_tokens | Δ from prior turn |
|---|---|---|
| 1 | 1,374 | — |
| 2 | 7,603 | +6,229 |
| 3 | 14,038 | +6,435 |
| 4 | 31,928 | +17,890 |

Same correct identification (1873013). Turn 2 unchanged (that's
`search_releases`, untouched by this fix). Turn 3's delta dropped from
+15,176 to +6,435 (-58%) — direct evidence the `get_master_versions` cap is
working. Turn 4's delta barely moved (+17,924 → +17,890), which is itself
useful evidence: it confirms that jump is `get_release`'s uncapped payload,
not `get_master_versions`, and is the next lever to pull. Final total:
40,703 → 31,928 input tokens (-22%) from this one change alone.

**Observed — AFTER full fix (post `get_release` trimming + `src/context/`
pruning):** TODO — rerun the same prompt once those land and paste the
matching table here for the complete before/after.
