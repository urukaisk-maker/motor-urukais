import test from "node:test";
import assert from "node:assert/strict";
import { guardedHttpRequest, processExecution } from "../src/index.js";
import { createStore } from "@flux/store";
import type { FlowDefinition } from "@flux/engine";

for (const url of ["http://127.0.0.1/admin", "http://localhost/", "http://169.254.169.254/latest/meta-data", "ftp://example.com/file"]) {
  test(`blocks unsafe outbound URL ${url}`, async () => assert.rejects(() => guardedHttpRequest({ url, method: "GET", headers: {} })));
}
test("processes a webhook-only run against a saved flow snapshot", async () => {
  const store = createStore();
  const flow: FlowDefinition = { id: "only-trigger", name: "Webhook only", active: true, nodes: [{ id: "hook", type: "webhook", name: "Receive" }], edges: [] };
  await store.saveFlow(flow);
  const now = new Date().toISOString();
  await store.createExecution({ id: "exec-1", flowId: flow.id, flowName: flow.name, flowSnapshot: flow, status: "queued", payload: { hello: "world" }, results: [], createdAt: now, updatedAt: now });
  await store.saveFlow({ ...flow, name: "changed after enqueue" });
  await processExecution(store, "exec-1");
  const result = await store.getExecution("exec-1");
  assert.equal(result?.status, "succeeded");
  assert.equal((result?.output as { hello: string }).hello, "world");
  assert.equal(result?.flowSnapshot.name, "Webhook only");
});
