import test from "node:test";
import assert from "node:assert/strict";
import { executeFlow, validateFlow, type FlowDefinition } from "../src/index.js";

const sample: FlowDefinition = {
  id: "sample", name: "Order intake", active: true,
  nodes: [
    { id: "hook", type: "webhook", name: "Receive order" },
    { id: "shape", type: "transform", name: "Normalize payload", config: { mapping: { orderId: "{{id}}", message: "received {{customer.name}}", source: "webhook" } } },
    { id: "send", type: "http", name: "Send to endpoint", config: { url: "https://example.test/orders", method: "POST", body: { orderId: "{{orderId}}" } } }
  ], edges: [{ source: "hook", target: "shape" }, { source: "shape", target: "send" }]
};

test("validates the example graph", () => assert.deepEqual(validateFlow(sample), []));
test("rejects cycles and unconnected nodes", () => {
  const invalid = { ...sample, edges: [...sample.edges, { source: "send", target: "shape" }] };
  assert.ok(validateFlow(invalid).some((error) => error.includes("cycle")));
});
test("rejects branching because the MVP executor is sequential", () => {
  const invalid = { ...sample, nodes: [...sample.nodes, { id: "extra", type: "http" as const, name: "Second request" }], edges: [...sample.edges, { source: "shape", target: "extra" }] };
  assert.ok(validateFlow(invalid).some((error) => error.includes("branching is not supported")));
});
test("runs sequentially and stores intermediate results without making a network call", async () => {
  const results: string[] = [];
  const run = await executeFlow(sample, { id: 42, customer: { name: "Mina" } }, {
    onNodeResult: (result) => { if (result.status !== "running") results.push(result.nodeId); },
    httpRequest: async (request) => ({ status: 202, body: request.body })
  });
  assert.deepEqual(results, ["hook", "shape", "send"]);
  assert.deepEqual(run.output, { status: 202, body: { orderId: 42 } });
  assert.equal((run.results[1].output as { message: string }).message, "received Mina");
});
test("records a failed node and its completed predecessor", async () => {
  await assert.rejects(() => executeFlow(sample, { id: 1 }, { httpRequest: async () => { throw new Error("upstream unavailable"); } }), (error: unknown) => {
    assert.deepEqual((error as { results: { status: string }[] }).results.map((item) => item.status), ["succeeded", "succeeded", "failed"]);
    return true;
  });
});
