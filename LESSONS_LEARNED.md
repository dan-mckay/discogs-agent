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
