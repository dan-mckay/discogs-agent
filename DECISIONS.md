# DECISIONS.md

Every trade-off decided, with the alternative rejected and why. This becomes
the interview script.

---

## Day 1 — calculator tool defined inline in `loop.ts`, not `src/tools/`

**Decided:** the dummy calculator tool (schema + executor) lives directly in
`loop.ts` for Day 1.

**Rejected alternative:** splitting it into `src/tools/` now, as its own
schema/executor files.

**Why:** `src/tools/` is reserved for the real Discogs tools starting Day
2–3 — schemas, Zod validation, typed executors, error handling. The
calculator is a one-off throwaway used only to observe the wire protocol.
Splitting a single-use dummy tool into its own module/directory structure
would be a premature abstraction with no real payoff — it exists to be
deleted or ignored once Day 2 starts.

---

## Day 1 — hard iteration cap instead of `while (true)`

**Decided:** the loop runs as `for (let i = 0; i < 10; i++)` rather than an
unbounded `while (true)`.

**Rejected alternative:** no cap at all, relying solely on `stop_reason`
to end the loop.

**Why:** relying only on the model's own "I'm done" signal (`stop_reason`)
has no backstop if that signal never comes — a stuck loop (bad prompt,
model confusion, a bug in how tool results are fed back) would otherwise
run indefinitely, and every iteration is a real, billed API call. `10` is a
placeholder, not a tuned number — deliberately generous headroom for a
task that should only ever need 1–3 tool calls. This is meant to be
replaced by a cap set from real measured turn counts once the eval harness
(Day 8–9) exists, not treated as a considered constant.
