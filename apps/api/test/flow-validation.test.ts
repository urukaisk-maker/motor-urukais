import test from "node:test";
import assert from "node:assert/strict";
import { validateFlow } from "@flux/engine";
import { sampleFlow } from "../src/sample-flow.js";

test("sample flow satisfies the engine contract", () => assert.deepEqual(validateFlow(sampleFlow), []));
test("rejects an unknown edge target", () => {
  const invalid = { ...sampleFlow, edges: [{ source: "webhook", target: "missing" }] };
  assert.ok(validateFlow(invalid).some((error) => error.includes("nodo desconocido")));
});
