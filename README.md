# Flux — visual workflow studio

Flux is a TypeScript workflow automation MVP. Build a visual, sequential flow that receives a webhook, transforms JSON fields, and sends an HTTP request. Activate it, trigger a test event, and inspect each node's state and partial output.

> **MVP boundary:** webhook, transform and HTTP request nodes only. No branching, subflows, user code, credential vault, or automatic retries. External HTTP actions can be duplicated; exactly-once delivery is not guaranteed.

## Acceptance criteria

- [x] Edit a visual, sequential webhook → transform → HTTP flow.
- [x] Validate node IDs, edges, trigger count, cycles and incoming connections.
- [x] Execute nodes sequentially and retain per-node results on success or failure.
- [x] Queue work with Redis/BullMQ in Docker Compose; run engine tests without infrastructure.
- [x] Save flows and executions to PostgreSQL in Compose mode.
- [x] Include a reproducible example and architecture/security notes.
- [x] Snapshot the flow definition with each execution.
- [ ] Add authentication, encrypted credential storage and tenant boundaries before any multi-user deployment.

## Stack and layout

- `apps/web` — React, Vite, orange/charcoal responsive editor and execution viewer.
- `apps/api` — Fastify API and webhook receiver.
- `apps/worker` — BullMQ execution worker.
- `packages/engine` — independent graph validator/interpreter and tests.
- `packages/runtime` — execution persistence and guarded HTTP effects.
- `packages/store` — PostgreSQL adapter plus in-memory dev adapter.
- `examples/webhook-transform-http.json` — example flow definition.
- `docs/architecture.md`, `docs/security.md` — system boundaries and security limitations.

## Run locally without Docker

Requires Node.js 20+ and npm 10+.

```bash
npm install
npm run dev
```

Open the Vite URL printed in the terminal (normally `http://localhost:5173`). This quick-start uses in-memory storage and an inline development runner; data disappears on restart. The sample flow is seeded automatically. Its HTTP node targets `api.example.com`, so update the HTTP node to a service you control before testing a real external request. Outbound destinations are checked by the API runtime.

## Run the full local stack with Docker Compose

The Compose stack is included. This workspace has no Docker binary, so the stack cannot be run interactively here; the GitHub Actions `compose-smoke` job validates the Compose config and runs the full stack on a Docker-enabled runner for each push and pull request. On a machine with Docker Engine and the Compose plugin, the startup sequence is:

```bash
cp .env.example .env
docker compose up --build
```

If that stack starts successfully, open `http://localhost:5173`. Compose is configured to start the web editor, API, independent worker, PostgreSQL and Redis; flow and execution data use the `postgres_data` volume. Stop with `docker compose down`; add `-v` only when you intend to remove local database data. The verified quick-start in this workspace is `npm run dev` above.

## Verify

```bash
npm test
npm run typecheck
npm run build
```

The engine tests use stubbed HTTP effects; they do not call external services. For a live webhook test, activate the flow in the editor, choose a public endpoint you control, save the flow, then use **Test workflow**. The editor sends a sample JSON event. Inspect the execution history for each node's output.

## API quick reference

- `GET /api/flows` — list definitions.
- `POST /api/flows` — validate and save a definition.
- `PATCH /api/flows/:id` — activate or pause a flow.
- `POST /api/webhooks/:id` — trigger an active flow with a JSON body; returns `202` plus an execution ID.
- `GET /api/executions` and `GET /api/executions/:id` — inspect status and node-level results.
- `POST /api/executions/:id/retry` — create a fresh execution from a failed run's saved flow/payload; may repeat external side effects.
- `GET /health` — process/queue health.

See [the example flow](examples/webhook-transform-http.json), [architecture](docs/architecture.md), and [security notes](docs/security.md). This repository is a portfolio MVP; it is not yet suitable for untrusted multi-tenant workloads.
