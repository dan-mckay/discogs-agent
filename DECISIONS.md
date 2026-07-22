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

---

## Day 4 — `get_master_versions` refuses and nudges rather than silently truncating

**Decided:** when `masterVersions.pagination.items > PAGE_CAP` and neither
`country` nor `format` was supplied, the executor throws (surfaced as an
`is_error` tool_result) instead of returning page 1 silently.

**Rejected alternative:** silently capping to `PAGE_CAP` and returning
whatever fits, or auto-picking a country/format filter on the model's
behalf.

**Why:** silently truncating a versions list with hundreds of pressings
would hide missing candidates from the model with no signal anything was
cut — a real hazard for pressing-level identification, where the correct
answer might be in the truncated tail. Feeding the constraint back as an
error lets the model self-correct (add a filter) using Day 3's existing
error-recovery path, instead of adding a second, parallel
truncation-notice mechanism.

---

## Day 4 — payload trimming keeps only the fields the task actually reads

**Decided:** `trimDiscogsRelease` and `trimDiscogsSearchResult`
(`src/tools/executors.ts`) whitelist a fixed small field set — 13 fields
for `get_release`, 9 for `search_releases` — dropping `notes`, `genres`,
`styles`, `tracklist`, and untyped blobs like `images`/`videos`/
`companies`.

**Rejected alternative:** passing the raw Discogs API response straight
through.

**Why:** the nightmare-case measurement showed the untrimmed `get_release`
payload was the single largest contributor to turn-4 token growth (that
turn's delta dropped 69% once trimmed). None of the dropped fields are
used for pressing-level disambiguation (catalog number, format, country,
label, community stats) — they're pure token cost with no
decision-making value for this task.

---

## Day 4 — `pruneMessages` stubs stale tool_result content, exempts only the newest message

**Decided:** `pruneMessages` (`src/context/prune.ts`) walks the full
`messages` array on every request and replaces any `tool_result` content
over `CONTENT_LIMIT` (2000 chars) with a short placeholder string —
except in the single most recent message, which always passes through
unmodified.

**Rejected alternative:** a staleness window (e.g. exempt the last N
turns) or pruning by tool name/age instead of raw size.

**Why:** because every API request resends the full history, a large
tool_result is repaid on every subsequent turn until something removes
it — that's the mechanism behind the observed cumulative blowup (72,459
tokens over 4 turns for one unpruned run). Stubbing by size is the
simplest rule that captures "this was expensive and the model has
already acted on it"; exempting only the newest message, not a window,
keeps the rule to one condition instead of two. The accepted cost: this
can't control the *current* turn's peak size — confirmed by a follow-up
measurement — so peak control is payload trimming's job, not pruning's.

---

## Day 4 — `seenCalls` becomes `Map<string, string>` and replays the real result instead of erroring

**Decided:** `seenCalls` (`src/loop.ts`) stores `signature → content` and,
on an exact-duplicate tool call, returns the stored real content as a
normal (non-error) `tool_result` instead of Day 3's original
`is_error: true` "you already called this" nudge.

**Rejected alternative:** keeping the Day 3 `Set`-based behavior as-is.

**Why:** a second-model review caught that Day 3's dedup nudge ("use the
prior result") and Day 4's pruning made contradictory assumptions about
the same history — pruning can stub out the prior result before the
model tries to reuse it, so the nudge points at data that may no longer
exist in the model's view. Replaying the actual content sidesteps the
conflict: a replayed result re-enters as the newest message, so it's
exempt from pruning again rather than resolving to a stub. (Not caught
firing live across the runs tested — the fix is justified by the
architectural conflict, not an observed failure.)

---

## Day 4 — measure cumulative / peak / turn-count, not per-turn token deltas

**Decided:** context-management levers are evaluated on three separate
numbers per run — cumulative input tokens (sum across all turns = actual
$ cost), peak single-turn input tokens (= context-window safety margin),
and turn count (= latency) — not the per-turn token delta used in the
initial Day 4 measurement.

**Rejected alternative:** reading per-turn `input_tokens` deltas as the
cost signal (the original approach).

**Why:** per-turn deltas only looked like a valid proxy because turn
count happened to be constant (4) across the first three measured runs;
once pruning made turn count variable, that stopped holding, and a run
that "looked chaotic" on per-turn deltas was actually fine on the metric
that matters (final-turn residency 7,656 vs. 40,703+ unpruned). A
second-model review caught this before it produced a wrong conclusion
about pruning "not working." This metric discipline carries forward
directly into Day 5's compaction work and Day 7–8's eval harness — same
three numbers, not ad hoc token-reading.

---

## Day 5 — `getCostInUsd` throws on an unpriced model instead of defaulting to $0

**Decided:** `getCostInUsd` (`src/governance/pricing.ts`) throws when
`model` has no entry in the `modelPricing` table, rather than falling
back to a zero cost or omitting `cost_usd` from the log line.

**Rejected alternative:** default to `{ input: 0, output: 0 }` (or skip
the field) so a missing price never blocks the log write.

**Why:** a `$0` entry is worse than no entry — it looks like a complete,
valid record while silently understating the exact number this whole
day exists to produce. `noUncheckedIndexedAccess` already forces the
`undefined` case to be handled at the type level; throwing turns that
into a loud, immediate signal that an unpriced model reached production
code, matching how Day 3's validation/backoff/iteration-cap decisions
already treat real failures as failures, not silent degradations.

---

## Day 5 — `meter.ts` streams one NDJSON line per step instead of writing one summary object at the end

**Decided:** `logStep` (`src/governance/meter.ts`) opens a persistent
`fs.createWriteStream(..., { flags: "a" })` at module load and appends
one JSON line immediately after each `client.messages.create()` call.

**Rejected alternative:** accumulate step records in memory and write a
single JSON array/object per task once the loop finishes.

**Why:** Day 3's `MAX_ITERATIONS` cap literally throws when a run
doesn't resolve — a crash mid-run is a designed-for outcome in this
codebase, not an edge case to ignore. Writing once at the end would mean
the runs most worth measuring (the ones that hit a cap, error out, or
get killed) leave zero cost record behind. Streamed NDJSON means every
completed step is durably on disk before the next one starts, regardless
of how the run ends.

---

## Day 5 — `src/runtime/` renamed to `src/governance/` before any code landed beyond the empty directory

**Decided:** the directory PLAN.md originally sketched as `runtime/` is
`src/governance/` instead; PLAN.md's target layout and prose references
were updated to match.

**Rejected alternative:** keeping the name `runtime/` as originally
planned.

**Why:** "runtime" describes any code that executes — it says nothing
about what this directory is actually for. PLAN.md's own prose already
has the precise term: Section 2 calls this "a small governance runtime,"
and Day 9's line item is "governance runtime: budgets + routing." Naming
the directory after the term the plan already uses beats inventing new
vocabulary, and the rename was free — made while the directory held
nothing but one file (`meter.ts`), which moved with it.
