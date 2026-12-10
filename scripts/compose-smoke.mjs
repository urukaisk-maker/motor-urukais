import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const api = "http://127.0.0.1:4000";
const web = "http://127.0.0.1:5173";
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
let phase = "starting services";
async function getJson(path) {
  const response = await fetch(`${api}${path}`, { signal: AbortSignal.timeout(3_000) });
  if (!response.ok) throw new Error(`${path} returned ${response.status}: ${await response.text()}`);
  return response.json();
}
async function waitFor(description, fn, timeout = 90_000) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) { lastError = error; }
    await sleep(750);
  }
  throw new Error(`Timed out waiting for ${description}${lastError ? `: ${lastError.message}` : ""}`);
}

async function main() {
  phase = "API health";
  await waitFor("API health", async () => (await getJson("/health")).status === "ok");
  console.info("API is healthy; waiting for the web editor.");

  phase = "web editor readiness";
  const home = await waitFor("Vite web editor", async () => {
    const response = await fetch(web, { signal: AbortSignal.timeout(5_000) });
    return response.status === 200 ? response : null;
  });
  assert.match(await home.text(), /Flux — Workflow studio/);
  console.info("Web editor is responding; creating a webhook-only flow.");

  phase = "saving workflow to PostgreSQL";
  const flowId = `compose-smoke-${Date.now()}`;
  const flow = { id: flowId, name: "Compose persistence smoke test", active: true, nodes: [{ id: "trigger", type: "webhook", name: "Receive smoke event" }], edges: [] };
  const saved = await fetch(`${api}/api/flows`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(flow) });
  assert.equal(saved.status, 201, `Flow creation failed: ${await saved.text()}`);

  phase = "enqueueing and executing webhook through Redis/worker";
  const payload = { smoke: true, nonce: flowId };
  const trigger = await fetch(`${api}/api/webhooks/${flowId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
  const triggerBody = await trigger.json();
  assert.equal(trigger.status, 202, `Webhook enqueue failed: ${JSON.stringify(triggerBody)}`);
  const { executionId } = triggerBody;
  const completed = await waitFor("BullMQ worker execution", async () => {
    const run = await getJson(`/api/executions/${executionId}`);
    if (run.status === "failed") throw new Error(`Execution failed: ${run.error}`);
    return run.status === "succeeded" ? run : null;
  });
  assert.deepEqual(completed.output, payload, "Worker should preserve the webhook payload through the execution");
  console.info(`Execution ${executionId} completed through the Redis worker; restarting PostgreSQL to check volume persistence.`);

  phase = "PostgreSQL restart and volume persistence";
  execFileSync("docker", ["compose", "restart", "postgres"], { stdio: "inherit" });
  await waitFor("PostgreSQL recovery and persisted flow", async () => {
    const response = await fetch(`${api}/api/flows/${flowId}`, { signal: AbortSignal.timeout(3_000) });
    if (!response.ok) return false;
    const stored = await response.json();
    return stored.id === flowId;
  });
  console.info("Flow is readable after the database restart; restarting API and worker next.");

  phase = "API and worker restart recovery";
  execFileSync("docker", ["compose", "restart", "api", "worker"], { stdio: "inherit" });
  await waitFor("API after restart", async () => (await getJson("/health")).status === "ok");

  phase = "persisted flow and execution verification";
  const persistedFlow = await getJson(`/api/flows/${flowId}`);
  const persistedRun = await getJson(`/api/executions/${executionId}`);
  assert.equal(persistedFlow.id, flowId, "Flow should persist after PostgreSQL/API/worker restarts");
  assert.equal(persistedRun.status, "succeeded", "Execution should persist after restarts");
  assert.deepEqual(persistedRun.output, payload);
  console.info("Compose smoke test passed: web, API, Redis queue, worker, PostgreSQL, and persisted run state survived restarts.");
}

main().catch((error) => {
  const detail = `Compose smoke failed during ${phase}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`;
  console.error(detail);
  console.error(`::error title=Compose smoke failure::${detail.replace(/[\r\n]/g, " ")}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### Compose smoke failure\n\n${detail}\n`);
  process.exitCode = 1;
});
