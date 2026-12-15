# Chat performance

Baseline recorded before the region and instrumentation changes in this pass. Live TTFT was not collected: there is no Vercel MCP in this session, and `scripts/bench-chat.ts` needs a signed-in deployment URL plus model credentials. Numbers below are from the code path and the Supabase project record, not from guessed latencies.

## Environment

| Fact | Value | Source |
| --- | --- | --- |
| Supabase project | `boagent-dev` (`umqxzvvkziipswicjpvq`) | Supabase MCP `get_project` |
| Database region | `ap-south-1` | same |
| Chat function region before this pass | unset (Vercel default, typically `iad1`) | no `preferredRegion` on `app/api/chat/route.ts` |
| Interactive model | `grok-4.7` when `XAI_API_KEY` is set, otherwise Anthropic | `packages/agents/src/config.ts` |
| Specialist calls | Anthropic `completeObject` | `packages/agents/src/model.ts` |

## Request path before changes

`POST /api/chat` awaited these steps one after another:

1. `getTenantContext` (session, then membership)
2. Body parse and validation
3. `enforceModelLimit`
4. `chat_threads` upsert
5. `agent_runs` insert
6. `streamChat` (model time dominates)

No structured timing log existed. `onStepFinish` stored token counts only.

## Targets

| Metric | Target | Baseline |
| --- | --- | --- |
| TTFT p50 / p95 | 1.2s / 2.5s | not measured |
| Simple Q&A | under 4s | not measured |
| Plan draft | progress within 1s, finish under 15s | not measured |
| Panel after navigation | under 500ms | not measured |

## After this pass

| Change | Why | Expected effect | Measured |
| --- | --- | --- | --- |
| `preferredRegion = "bom1"` and `maxDuration = 60` on the chat route | Database is in `ap-south-1`; Mumbai is the matching Vercel region | Removes a cross-region hop on every Supabase call in the chat function | not re-benchmarked |
| `chat_timing` logs (phase, ms, ids, token counts) | Needed before claiming TTFT | None until a bench run | not re-benchmarked |
| `experimental_throttle` of 50ms on `useChat` | SDK option that batches stream re-renders | Less main-thread work while tokens arrive | not re-benchmarked |
| Anthropic `cacheControl: ephemeral` on specialist `generateText` | Static system prompt is stable; interactive chat is xAI and does not use this cache | Lower specialist input cost when Anthropic reports cache reads | confirm via `chat_timing` `cachedTokens` after a specialist call |

Fill the measured column by running `pnpm exec tsx scripts/bench-chat.ts` against a dev deployment with `CHAT_BENCH_URL` and a session cookie. Do not paste prompts or amounts into `docs/perf.md`.

## LangGraph engine

`AGENT_ENGINE` defaults to `legacy`, so these numbers are unchanged for the shipped path. No TTFT was collected for `langgraph`. The first intake pause does not call a model: `route` is a keyword check and `ask_user` only interrupts. That should reach the form sooner than a supervisor turn that waits on the chat model, but it was not timed. Later nodes (`planner`, `reviewer`) still call `completeObject` and are subject to the same specialist cache note above. Checkpoint reads add one Postgres round trip per turn when `LANGGRAPH_DATABASE_URL` is set. Use the direct connection in the same region as the database (`ap-south-1` / Vercel `bom1`).
