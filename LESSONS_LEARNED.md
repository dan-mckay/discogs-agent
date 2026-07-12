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
