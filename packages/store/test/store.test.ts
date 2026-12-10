import test from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/index.js";
import type { FlowDefinition } from "@flux/engine";

const flow: FlowDefinition = { id: "snapshot-test", name: "Snapshot", active: true, nodes: [{ id: "hook", type: "webhook", name: "Trigger" }], edges: [] };
test("in-memory development store retains flow snapshots and execution state", async () => {
  const store = createStore(); await store.init(); await store.saveFlow(flow);
  const timestamp = new Date().toISOString();
  await store.createExecution({ id: "run-1", flowId: flow.id, flowName: flow.name, flowSnapshot: structuredClone(flow), status: "queued", payload: { id: 7 }, results: [], createdAt: timestamp, updatedAt: timestamp });
  await store.updateExecution("run-1", { status: "running", results: [{ nodeId: "hook", nodeName: "Trigger", status: "succeeded", startedAt: timestamp, finishedAt: timestamp, output: { id: 7 } }] });
  const run = await store.getExecution("run-1");
  assert.equal(run?.status, "running"); assert.equal(run?.flowSnapshot.id, flow.id); assert.equal(run?.results.length, 1);
  await store.close();
});
