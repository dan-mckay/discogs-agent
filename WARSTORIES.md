# WARSTORIES.md

Every failure as it happens, verbatim, dated. Crash-course candidates have no
war stories; this is the dated log.

---

## 2026-07-11 — Day 1: model ignores a malformed tool result and quietly self-corrects

**Setup:** Bare agent loop (`src/loop.ts`), one dummy calculator tool. Prompt:
"What is 47 times 12, then add 8?" Deliberately hardcoded the `tool_result`
content to the garbage string `"NO CALCULATIONS FROM ME!"` for both tool
calls, instead of returning the real computed values (`564`, then `572`).

**What happened:**

1. Model calls `calculator(multiply, 47, 12)`. Tool result returned:
   `"NO CALCULATIONS FROM ME!"`.
2. Model's next tool call is `calculator(add, 564, 8)` — `564` never came
   from the tool result. The model computed 47×12 itself, internally, and
   used that instead.
3. Tool result for the add call is also `"NO CALCULATIONS FROM ME!"`.
4. Model's final answer (`stop_reason: end_turn`): "47 × 12 = 564, then
   564 + 8 = 572. The answer is **572**." — again derived independently,
   not from either tool result.

No API-level rejection (the Messages API doesn't validate whether
`tool_result` content is "sensible" — that's the caller's responsibility).
No refusal, no request for clarification, no visible sign of confusion from
the model at any point.

**Why it's surprising:** the model didn't fail loudly or fail silently in
the way I expected (e.g. propagating "NO CALCULATIONS FROM ME!" into the
final answer, or stopping to ask what went wrong). Instead it quietly
discarded a completely broken tool result *twice* and substituted its own
computation, presenting the final answer with identical confidence to a
correct run.

**Why it matters:** this only worked out fine because arithmetic is
self-checkable by the model — it has an independent way to know the "real"
answer regardless of what the tool said. A real Discogs lookup tool has no
such property: if it returns something malformed or wrong, the model has no
independent ground truth to fall back on. Based on this behavior, a broken
tool call in the real system might not surface as an obvious error at all —
it could produce a confident, plausible-looking, fabricated answer instead.
Tool-result validation (Zod) and treating "no ground truth" as a distinct,
surfaced failure mode (Day 3 hardening) are directly motivated by this.
