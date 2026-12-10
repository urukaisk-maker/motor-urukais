import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { sampleFlow } from "../src/sample-flow.js";
import { createStore } from "@flux/store";
import type { FlowDefinition } from "@flux/engine";

function oldSampleFlow(): FlowDefinition {
  const flow = structuredClone(sampleFlow);
  flow.name = "Order intake";
  flow.nodes[0].name = "Webhook received";
  flow.nodes[1].name = "Shape payload";
  flow.nodes[2].name = "Send to HTTP endpoint";
  (flow.nodes[1].config!.mapping as Record<string, unknown>).event = "order.received";
  return flow;
}

test("startup migration localizes the previous default sample name", async () => {
  const store = createStore();
  await store.init();
  await store.saveFlow(oldSampleFlow());
  const app = await createApp({ store });
  await app.close();
  assert.equal((await store.getFlow(sampleFlow.id))?.name, sampleFlow.name);
});

test("startup migration only localizes unchanged sample fields and is idempotent", async () => {
  const store = createStore();
  await store.init();
  const existing = oldSampleFlow();
  existing.name = "My custom flow";
  existing.active = false;
  existing.nodes[1].name = "My custom transform";
  existing.nodes[1].config!.mapping = {
    ...(existing.nodes[1].config!.mapping as Record<string, unknown>),
    customField: "keep this value"
  };
  existing.nodes[2].config!.url = "https://custom.example.test/orders";
  await store.saveFlow(existing);

  const unrelated = oldSampleFlow();
  unrelated.id = "unrelated-flow";
  await store.saveFlow(unrelated);

  const firstApp = await createApp({ store });
  await firstApp.close();

  const migrated = await store.getFlow(sampleFlow.id);
  assert.ok(migrated);
  assert.equal(migrated.name, "My custom flow");
  assert.equal(migrated.active, false);
  assert.equal(migrated.nodes[0].name, "Pedido recibido");
  assert.equal(migrated.nodes[1].name, "My custom transform");
  assert.equal(migrated.nodes[2].name, "Enviar a un servicio HTTP");
  assert.equal((migrated.nodes[1].config!.mapping as Record<string, unknown>).event, "pedido.recibido");
  assert.equal((migrated.nodes[1].config!.mapping as Record<string, unknown>).customField, "keep this value");
  assert.equal(migrated.nodes[2].config!.url, "https://custom.example.test/orders");
  assert.deepEqual(await store.getFlow("unrelated-flow"), unrelated);

  const afterFirstMigration = structuredClone(migrated);
  const secondApp = await createApp({ store });
  await secondApp.close();
  assert.deepEqual(await store.getFlow(sampleFlow.id), afterFirstMigration);
  assert.deepEqual(await store.getFlow("unrelated-flow"), unrelated);
});
