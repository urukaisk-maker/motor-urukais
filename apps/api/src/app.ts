import Fastify from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import sensible from "@fastify/sensible";
import type { Queue } from "bullmq";
import { randomUUID } from "node:crypto";
import { validateFlow, type FlowDefinition } from "@flux/engine";
import { createStore } from "@flux/store";
import { processExecution } from "@flux/runtime";
import { sampleFlow } from "./sample-flow.js";

type Store = ReturnType<typeof createStore>;
export async function createApp(options: { store: Store; queue?: Queue; corsOrigin?: string; logger?: boolean }) {
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 1024 * 1024 });
  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, { origin: options.corsOrigin?.split(",") ?? true });
  await app.register(rateLimit, { max: 120, timeWindow: "1 minute" });
  await app.register(sensible);
  const { store, queue } = options;
  await store.init();
  if ((await store.listFlows()).length === 0) await store.saveFlow(sampleFlow);
  else {
    const existingSample = await store.getFlow(sampleFlow.id);
    if (existingSample) {
      const seeded = structuredClone(existingSample);
      let changed = false;
      if (seeded.name === "Order intake") { seeded.name = sampleFlow.name; changed = true; }
      const translatedNodeNames: Record<string, string> = { "Webhook received": "Pedido recibido", "Shape payload": "Preparar datos", "Send to HTTP endpoint": "Enviar a un servicio HTTP" };
      for (const node of seeded.nodes) {
        if (translatedNodeNames[node.name]) { node.name = translatedNodeNames[node.name]; changed = true; }
        const mapping = node.config?.mapping;
        if (node.type === "transform" && mapping && typeof mapping === "object" && !Array.isArray(mapping) && (mapping as Record<string, unknown>).event === "order.received") {
          (mapping as Record<string, unknown>).event = "pedido.recibido";
          changed = true;
        }
      }
      if (changed) await store.saveFlow(seeded);
    }
  }
  const flowSchema = { type: "object", required: ["name", "active", "nodes", "edges"], additionalProperties: true, properties: { name: { type: "string", minLength: 1, maxLength: 120 }, active: { type: "boolean" }, nodes: { type: "array" }, edges: { type: "array" } } } as const;
  async function enqueueExecution(id: string) {
    if (queue) await queue.add("execute", { executionId: id }, { attempts: 1, removeOnComplete: 500, removeOnFail: 1000 });
    else setTimeout(() => { void processExecution(store, id).catch((error) => app.log.error(error)); }, 0);
  }

  app.get("/health", async () => ({ status: "ok", queue: queue ? "redis" : "inline-dev" }));
  app.get("/api/flows", async () => store.listFlows());
  app.get<{ Params: { id: string } }>("/api/flows/:id", async (request, reply) => (await store.getFlow(request.params.id)) ?? reply.notFound("No se encontró el flujo"));
  app.post<{ Body: Partial<FlowDefinition> }>("/api/flows", { schema: { body: flowSchema } }, async (request, reply) => {
    const body = request.body;
    const flow: FlowDefinition = { id: body.id ?? randomUUID(), name: body.name!, active: body.active ?? false, nodes: body.nodes ?? [], edges: body.edges ?? [] };
    const errors = validateFlow(flow);
    if (errors.length) return reply.code(400).send({ error: "Flujo no válido", details: errors });
    await store.saveFlow(flow); return reply.code(201).send(flow);
  });
  app.patch<{ Params: { id: string }; Body: { active?: boolean } }>("/api/flows/:id", async (request, reply) => {
    const flow = await store.getFlow(request.params.id); if (!flow) return reply.notFound("No se encontró el flujo");
    if (typeof request.body?.active === "boolean") flow.active = request.body.active;
    const errors = validateFlow(flow); if (errors.length) return reply.code(400).send({ error: "Flujo no válido", details: errors });
    await store.saveFlow(flow); return flow;
  });
  app.get("/api/executions", async () => store.listExecutions());
  app.get<{ Params: { id: string } }>("/api/executions/:id", async (request, reply) => (await store.getExecution(request.params.id)) ?? reply.notFound("No se encontró la ejecución"));
  app.post<{ Params: { id: string }; Body: unknown }>("/api/webhooks/:id", async (request, reply) => {
    const flow = await store.getFlow(request.params.id);
    if (!flow) return reply.notFound("No se encontró el flujo");
    if (!flow.active) return reply.code(409).send({ error: "Este flujo está inactivo." });
    const errors = validateFlow(flow); if (errors.length) return reply.code(400).send({ error: "Flujo no válido", details: errors });
    const now = new Date().toISOString(); const id = randomUUID();
    await store.createExecution({ id, flowId: flow.id, flowName: flow.name, flowSnapshot: structuredClone(flow), status: "queued", payload: request.body ?? {}, results: [], createdAt: now, updatedAt: now });
    await enqueueExecution(id);
    return reply.code(202).send({ executionId: id, status: "queued" });
  });
  app.post<{ Params: { id: string } }>("/api/executions/:id/retry", async (request, reply) => {
    const previous = await store.getExecution(request.params.id);
    if (!previous) return reply.notFound("No se encontró la ejecución");
    if (previous.status !== "failed") return reply.code(409).send({ error: "Solo se pueden reintentar las ejecuciones fallidas." });
    const now = new Date().toISOString(); const id = randomUUID();
    await store.createExecution({ id, flowId: previous.flowId, flowName: previous.flowName, flowSnapshot: previous.flowSnapshot, status: "queued", payload: previous.payload, results: [], createdAt: now, updatedAt: now });
    await enqueueExecution(id);
    return reply.code(202).send({ executionId: id, status: "queued", retryOf: previous.id, warning: "La solicitud HTTP externa podría repetirse." });
  });

  app.addHook("onClose", async () => { await queue?.close(); await store.close(); });
  return app;
}
