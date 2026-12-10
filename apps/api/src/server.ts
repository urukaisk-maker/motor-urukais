import Fastify from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import sensible from "@fastify/sensible";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { randomUUID } from "node:crypto";
import { validateFlow, type FlowDefinition } from "@flux/engine";
import { createStore } from "@flux/store";
import { processExecution } from "@flux/runtime";
import { sampleFlow } from "./sample-flow.js";

const app = Fastify({ logger: true, bodyLimit: 1024 * 1024 });
await app.register(helmet, { contentSecurityPolicy: false });
await app.register(cors, { origin: process.env.CORS_ORIGIN?.split(",") ?? true });
await app.register(rateLimit, { max: 120, timeWindow: "1 minute" });
await app.register(sensible);
const store = createStore(process.env.DATABASE_URL);
await store.init();
if ((await store.listFlows()).length === 0) await store.saveFlow(sampleFlow);
const redisUrl = process.env.REDIS_URL;
let queue: Queue | undefined;
if (redisUrl) queue = new Queue("flow-runs", { connection: new Redis(redisUrl, { maxRetriesPerRequest: null }) });
const flowSchema = { type: "object", required: ["name", "active", "nodes", "edges"], additionalProperties: true, properties: { name: { type: "string", minLength: 1, maxLength: 120 }, active: { type: "boolean" }, nodes: { type: "array" }, edges: { type: "array" } } } as const;
async function enqueueExecution(id: string) {
  if (queue) await queue.add("execute", { executionId: id }, { attempts: 1, removeOnComplete: 500, removeOnFail: 1000 });
  else setTimeout(() => { void processExecution(store, id).catch((error) => app.log.error(error)); }, 0);
}

app.get("/health", async () => ({ status: "ok", queue: queue ? "redis" : "inline-dev" }));
app.get("/api/flows", async () => store.listFlows());
app.get<{ Params: { id: string } }>("/api/flows/:id", async (request, reply) => (await store.getFlow(request.params.id)) ?? reply.notFound("Flow not found"));
app.post<{ Body: Partial<FlowDefinition> }>("/api/flows", { schema: { body: flowSchema } }, async (request, reply) => {
  const body = request.body;
  const flow: FlowDefinition = { id: body.id ?? randomUUID(), name: body.name!, active: body.active ?? false, nodes: body.nodes ?? [], edges: body.edges ?? [] };
  const errors = validateFlow(flow);
  if (errors.length) return reply.code(400).send({ error: "Invalid flow", details: errors });
  await store.saveFlow(flow); return reply.code(201).send(flow);
});
app.patch<{ Params: { id: string }; Body: { active?: boolean } }>("/api/flows/:id", async (request, reply) => {
  const flow = await store.getFlow(request.params.id); if (!flow) return reply.notFound("Flow not found");
  if (typeof request.body?.active === "boolean") flow.active = request.body.active;
  const errors = validateFlow(flow); if (errors.length) return reply.code(400).send({ error: "Invalid flow", details: errors });
  await store.saveFlow(flow); return flow;
});
app.get("/api/executions", async () => store.listExecutions());
app.get<{ Params: { id: string } }>("/api/executions/:id", async (request, reply) => (await store.getExecution(request.params.id)) ?? reply.notFound("Execution not found"));
app.post<{ Params: { id: string }; Body: unknown }>("/api/webhooks/:id", async (request, reply) => {
  const flow = await store.getFlow(request.params.id);
  if (!flow) return reply.notFound("Flow not found");
  if (!flow.active) return reply.code(409).send({ error: "This flow is inactive." });
  const errors = validateFlow(flow); if (errors.length) return reply.code(400).send({ error: "Invalid flow", details: errors });
  const now = new Date().toISOString(); const id = randomUUID();
  await store.createExecution({ id, flowId: flow.id, flowName: flow.name, flowSnapshot: structuredClone(flow), status: "queued", payload: request.body ?? {}, results: [], createdAt: now, updatedAt: now });
  await enqueueExecution(id);
  return reply.code(202).send({ executionId: id, status: "queued" });
});
app.post<{ Params: { id: string } }>("/api/executions/:id/retry", async (request, reply) => {
  const previous = await store.getExecution(request.params.id);
  if (!previous) return reply.notFound("Execution not found");
  if (previous.status !== "failed") return reply.code(409).send({ error: "Only failed executions can be retried." });
  const now = new Date().toISOString(); const id = randomUUID();
  await store.createExecution({ id, flowId: previous.flowId, flowName: previous.flowName, flowSnapshot: previous.flowSnapshot, status: "queued", payload: previous.payload, results: [], createdAt: now, updatedAt: now });
  await enqueueExecution(id);
  return reply.code(202).send({ executionId: id, status: "queued", retryOf: previous.id, warning: "External HTTP side effects may be repeated." });
});

app.addHook("onClose", async () => { await queue?.close(); await store.close(); });
const port = Number(process.env.API_PORT ?? 4000);
await app.listen({ port, host: "0.0.0.0" });
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => { void app.close(); });
