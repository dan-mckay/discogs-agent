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
(Day 7–8) exists, not treated as a considered constant.

---

## Day 2 — Discogs plumbing in `src/discogs/`, not `src/tools/`

**Decided:** the HTTP client + response types (`client.ts`, `types.ts`) live
in `src/discogs/`. `src/tools/` holds only the Anthropic-facing schemas and
executors.

**Rejected alternative:** one combined file/directory under `src/tools/`.

**Why:** PLAN.md §7 reserves `src/tools/` for code an interviewer would ask
about. Plain REST plumbing has no agent-specific design in it — commodity
code, not load-bearing.

---

## Day 2 — executors throw, `loop.ts` catches once at dispatch

**Decided:** executors don't catch their own errors; `loop.ts`'s dispatch
loop catches per tool_use block and sets `is_error: true` on failure.

**Rejected alternative:** each executor catches and returns a formatted
error string.

**Why:** a plain string can't distinguish success from failure, so
`is_error` needs errors to surface as errors, not strings. Catching once at
dispatch avoids duplicating the same try/catch four times.

---

## Day 3 — Zod schemas replace the plain interfaces in `src/tools/`

**Decided:** `src/tools/types.ts` is deleted; `src/tools/validation.ts`
holds a `z.object(...)` schema per tool plus a type inferred from it
(`z.infer<typeof Schema>`), and `loop.ts` calls `.safeParse()` on each
`tool_use` block's `input` before dispatching to an executor.

**Rejected alternative:** keeping the plain TS interfaces and casting
`block.input as GetReleaseInput` as before.

**Why:** the Anthropic API's `input_schema` on a tool is a hint to the
model, not an enforced contract — a cast trusts unvalidated model output.
Zod validates the actual runtime shape; a failed parse becomes an
`is_error: true` tool_result fed back to the model instead of a crash or
silently wrong data.

---

## Day 3 — retry only on 429, exponential backoff + jitter, seconds not ms

**Decided:** `discogsGet` retries only `response.status === 429` (other
non-ok statuses throw immediately, unretried), up to 5 attempts, sleeping
`Retry-After` if present or `2 ** i * 1000 + jitter` ms otherwise.

**Rejected alternative:** retrying every non-ok status; a sub-second base
delay (100ms-order).

**Why:** retrying a 404 or other permanent failure wastes calls for
nothing. The delay base is seconds, not ms, because Discogs' authenticated
limit (60/min) is a moving 60-second window, not a fixed-interval reset —
confirmed via Discogs' own API docs, which also confirm no `Retry-After`
header is actually sent on 429s in practice, so the exponential fallback
is the path that actually runs.

---

## Day 3 — duplicate-call detection checks before the executor runs, not after

**Decided:** in each tool_use dispatch case, build a `name:args` signature
from the validated (Zod-parsed) input and check it against a `Set<string>`
*before* calling the executor; only add to the set and call out to Discogs
if it's new.

**Rejected alternative:** calling the executor first and only checking
afterward whether to relay or discard the result.

**Why:** the entire point is to skip the redundant network call on an
exact repeat, not just hide its result after paying for it — checking
after execution wastes the same rate-limit budget backoff is trying to
protect.

---

## Day 3 — max-iterations cap throws, and `i` is declared outside the `for`

**Decided:** `let i = 0` is declared before `for (; i < MAX_ITERATIONS;
i++)`, so its final value is readable after the loop; if the loop exits by
exhausting `MAX_ITERATIONS` rather than an early `break`, an `Error` is
thrown.

**Rejected alternative:** `console.log`-ing a warning and letting the
script exit normally (exit code 0).

**Why:** matches the failure signaling `discogsGet` already uses on
exhausted retries — a runaway loop is a real failure, not just
informational, and should propagate as one rather than exiting clean.
