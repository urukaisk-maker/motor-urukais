import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { createStore } from "@flux/store";
import { sampleFlow } from "../src/sample-flow.js";

function stubQueue() {
  const jobs: unknown[][] = [];
  return { jobs, queue: { add: async (...args: unknown[]) => { jobs.push(args); return {}; }, close: async () => {} } };
}

test("retry endpoint creates a fresh run from the failed run's immutable inputs", async () => {
  const store = createStore(); const { jobs, queue } = stubQueue();
  const app = await createApp({ store, queue: queue as never });
  const now = new Date().toISOString();
  await store.createExecution({ id: "failed-run", flowId: sampleFlow.id, flowName: sampleFlow.name, flowSnapshot: structuredClone(sampleFlow), status: "failed", payload: { order: { id: "OR-1" } }, results: [{ nodeId: "webhook", nodeName: "Webhook received", status: "succeeded", startedAt: now, finishedAt: now }], error: "destination unavailable", createdAt: now, updatedAt: now });
  try {
    const response = await app.inject({ method: "POST", url: "/api/executions/failed-run/retry" });
    assert.equal(response.statusCode, 202);
    const body = response.json() as { executionId: string; retryOf: string; warning: string };
    assert.equal(body.retryOf, "failed-run"); assert.match(body.warning, /podría repetirse/);
    const retry = await store.getExecution(body.executionId);
    assert.equal(retry?.status, "queued"); assert.deepEqual(retry?.payload, { order: { id: "OR-1" } });
    assert.equal(retry?.flowSnapshot.id, sampleFlow.id); assert.deepEqual(retry?.results, []);
    assert.equal(jobs.length, 1);
  } finally { await app.close(); }
});

test("retry endpoint rejects runs that did not fail", async () => {
  const store = createStore(); const { queue } = stubQueue();
  const app = await createApp({ store, queue: queue as never });
  const now = new Date().toISOString();
  await store.createExecution({ id: "running-run", flowId: sampleFlow.id, flowName: sampleFlow.name, flowSnapshot: structuredClone(sampleFlow), status: "running", payload: {}, results: [], createdAt: now, updatedAt: now });
  try { const response = await app.inject({ method: "POST", url: "/api/executions/running-run/retry" }); assert.equal(response.statusCode, 409); }
  finally { await app.close(); }
});
