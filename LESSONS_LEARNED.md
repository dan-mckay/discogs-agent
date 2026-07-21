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

**Observed — AFTER levers #1+#2 (`get_master_versions` cap from above, plus
`get_release` trimmed via `trimDiscogsRelease` to 13 fields — drops `notes`,
`genres`, `styles`, `tracklist`, and everything untyped like `images`/
`videos`/`companies`; adds `num_for_sale`/`lowest_price`, which the model was
already relying on for pricing fallback and are now explicit instead of
riding along untyped):**

| Turn | input_tokens | Δ from prior turn |
|---|---|---|
| 1 | 1,374 | — |
| 2 | 7,603 | +6,229 |
| 3 | 15,110 | +7,507 |
| 4 | 20,706 | +5,596 |

Same correct identification (1873013). Turn 4's delta collapsed from
+17,890 to +5,596 (-69%) — confirms `get_release`'s untrimmed payload was
the other major contributor. Turn 3 actually grew slightly versus the
lever-#1-only run (+6,435 → +7,507) on an identical prompt — the model's
exact `get_master_versions` filter choice isn't deterministic run to run,
worth noting rather than smoothing over. Final total: 31,928 → 20,706 this
step (-35%); 40,703 → 20,706 overall (-49%, roughly halved) from both
levers combined.

**Observed — AFTER full fix (post `src/context/` pruning too):** see the
2026-07-20 follow-up entry below — the picture turned out more complicated
than a single before/after table, and the metric used above (final-turn
`input_tokens`) turned out to be the wrong one once turn count stopped
being constant across runs.

---

## 2026-07-20 — Day 4 follow-up: the per-turn metric was wrong, and a second model caught a real design conflict I missed

**Setup:** after building lever #3 (pruning), I ran the nightmare-case
prompt several more times and got results that didn't look like a clean
win — turn counts varying from 4 to 9, and one run (turn deltas
+34,138/-29,891/+30,723/-35,746) that looked more chaotic than the
unoptimized baseline. Rather than keep guessing from noisy runs, I wrote
up the full design + all data as `background-material/day4-pruning-
consult.md` and had a second model (Fable) analyze it independently.

**What was wrong with the original analysis:** I was reading per-turn
`input_tokens` as "the cost" of a run. It isn't — it's a *shape*. The
actual cost of a run is the **sum** of `input_tokens` across all its turns
(every turn resends the full history, so you pay for it every time);
context-window safety is the **peak** turn; latency is the **turn count**.
This only didn't matter in the first three runs above because turn count
happened to be constant (4) in all of them, so per-turn deltas were
accidentally a fair proxy. The moment pruning made turn count variable,
that stopped being true and I didn't notice.

**Full run comparison, corrected metrics:**

| Run | Levers | Turns | Cumulative | Peak | Final |
|---|---|---|---|---|---|
| 1 | none | 4 | 72,459 | 40,703 | 40,703 |
| 2 | #1 | 4 | 54,943 | 31,928 | 31,928 |
| 3 | #1+#2 | 4 | 44,793 | 20,706 | 20,706 |
| 4 | #1+#2+#3 | 6 | 38,640 | 16,993 | 7,656 |
| 5 | #1+#2, pruning off (control) | 9 | 219,508 | 41,209 | 41,209 |
| 6 | #1+#2+#3 | 7 | 97,152 | 38,089 | 2,343 |
| 7 | #1+#2+#3 | 4 | 25,262 | 9,020 | 7,259 |
| 8 | #1+#2+#3 | 7 | 73,087 | 39,322 | 8,390 |

**Two real findings from Fable's analysis, both verified against the
code, not just theorized:**

1. **Pruning cannot control the *peak* by construction.** The most recent
   turn's results are always exempt (the model hasn't acted on them yet),
   so peak input size is set entirely by however much the model chose to
   fetch in its single greediest turn — pruning only cleans up
   *afterwards*. Run 6 vs Run 4's very different peaks (38,089 vs 16,993)
   is fetch-pattern variance, not the pruning design working well in one
   case and badly in another. Peak control has to come from payload
   trimming/caps upstream — which is exactly what runs 2→3 already
   demonstrated with zero pruning involved.
2. **Two Day 3/4 features ship with contradictory assumptions about the
   same shared state.** Day 3's duplicate-call detection tells the model
   "you already called this, use the prior result" — but by the time the
   model might want to re-read that result, Day 4's pruning may have
   already replaced it with a stub. The instruction points at data that no
   longer exists in the model's view. Neither feature is wrong in
   isolation; each was built and tested separately (Day 3 against a
   rate-limit storm, Day 4 against short runs) and neither was revisited
   once the other landed — a classic shared-mutable-state conflict, not
   novel to agents, just newly instantiated here.

**Follow-up runs 7 and 8**, with per-turn tool-name + prune-stub logging
added specifically to test finding #2: **the dedup conflict never fired in
either run.** Both times the model explored genuinely different candidates
(different search queries, different `release_id`s) rather than repeating
an exact call — so `toolAlreadyCalled` was never triggered, and there was
nothing for pruning to conflict with. This doesn't disprove the bug (it's
conditional on the model happening to repeat itself after a stub), but
it's real evidence it isn't the dominant driver of the turn-count
variance seen in runs 4-8.

**What run 8 surfaced instead, which is a bigger and more concrete
finding:** `search_releases` returned a **70,442-character** result at
one point — by far the largest single tool result observed all sprint.
`search_releases`'s `per_page` was never capped and its results were
never trimmed the way `get_release` was (lever #2) — it's the one payload
nobody fixed. Turn-count variance across runs 4-8 looks mostly explained
by ordinary disambiguation difficulty (run 8 tried two wrong `release_id`s
before the correct one) plus this uncapped payload, not by the dedup/
pruning interaction.

**Verdict:** keep the pruning mechanism — final-turn residency is
provably and consistently smaller with it on (7,656 / 2,343 / 7,259 /
8,390 vs. 40,703-41,209 without), which is the direct receipt that the
stub-and-exempt logic works exactly as designed. But the mechanism was
never going to fix peak context size or overall cost on its own, because
by construction it can't touch the most recent turn — that job belongs to
payload trimming (lever #1/#2's job), which needs to be finished for
`search_releases` too. The dedup/pruning conflict is a real, fixable bug
(`seenCalls` should memoize and replay the real result instead of
erroring) even though it wasn't caught firing live — the architectural
argument for it doesn't depend on catching an instance.

**Implication for how I'll test multi-feature interactions going
forward:** each context-management lever was validated in isolation and
looked correct on its own. The conflict only existed at the *composition*
of two features built on different days against different test scenarios.
Single-run smoke tests validate a feature; they don't validate a system of
features together. That's a testing-methodology lesson as much as a
context-management one.

**Both fixes landed.** `search_releases` now caps `per_page` (shared
`PAGE_CAP`) and trims each result to the 9 fields actually used for
disambiguation, the same pattern lever #2 used for `get_release`.
`seenCalls` is now a `Map<string, string>` (signature → content) instead
of a `Set<string>`: an exact-duplicate call replays the real stored
result instead of returning an `is_error` nudge, which resolves the
dedup/pruning conflict directly — a replayed result re-enters as the
newest turn's message, so it's exempt from pruning again rather than
pointing at a stub.
