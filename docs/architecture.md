# Architecture

Flux is a small TypeScript monorepo for visual, sequential automations. The initial scope is deliberately limited to one webhook trigger followed by transformation nodes and HTTP request nodes. Graph branches, subflows and user-supplied code are not supported.

## Components

- `apps/web`: React + Vite visual editor and execution history. Browser requests use relative `/api` URLs; Vite proxies those to the API.
- `apps/api`: Fastify endpoints for flow definitions, inbound webhook events and execution queries. It validates definitions before saving or triggering a run.
- `apps/worker`: BullMQ consumer. Queue messages contain execution IDs; payloads and intermediate results live in the store.
- `packages/engine`: dependency-light graph validator and sequential interpreter. Unit tests run without PostgreSQL, Redis, browser or network access.
- `packages/runtime`: worker orchestration and guarded outbound HTTP requests.
- `packages/store`: PostgreSQL-backed persistence when `DATABASE_URL` is configured; an in-memory adapter is used only by the host `npm run dev` quick-start.

## Execution lifecycle

1. A client sends JSON to `POST /api/webhooks/:flowId`.
2. The API rejects inactive or invalid flows, persists a `queued` execution and enqueues its ID in Redis.
3. The worker marks the run `running`, records each node's started/completed state and output, then writes `succeeded` or `failed`.
4. The UI polls `GET /api/executions` and `GET /api/executions/:id` to display progress and partial results.

Flow graphs are currently linear DAGs: exactly one webhook, no cycles, one incoming edge per non-trigger node, and at most one outgoing edge per node. Transform expressions only interpolate `{{path.to.value}}`; they do not evaluate JavaScript. The API stores an immutable flow snapshot with every execution, so edits made after enqueue do not change a queued run.

## Local modes

- Host quick-start (`npm run dev`): API uses in-memory storage and an inline execution queue; useful for UI/engine development, but state is lost on restart and there is no independent worker.
- Docker Compose: PostgreSQL stores flows and executions; Redis + BullMQ distribute runs to the separate worker service.

The GitHub Actions `compose-smoke` job builds this stack on a Docker-enabled runner, sends a webhook-only flow through Redis and the worker, tears down and recreates the full Compose stack without deleting volumes, and verifies the saved flow and execution remain available.

Automatic queue retries are disabled (`attempts: 1`). The execution record preserves node-level results after failure. `POST /api/executions/:id/retry` is an explicit manual operation that creates a new execution from the original snapshot and payload; it warns that external HTTP side effects can happen more than once unless the receiver provides idempotency.
