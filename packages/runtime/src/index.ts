import { isIP } from "node:net";
import { lookup } from "node:dns/promises";
import { executeFlow, type FlowDefinition, type HttpRequest } from "@flux/engine";
import type { createStore } from "@flux/store";

type Store = ReturnType<typeof createStore>;
function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split(".").map(Number); if (parts.length !== 4 || parts.some((v) => v < 0 || v > 255)) return true;
  const [a,b] = parts;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 0 || b === 168)) || (a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}
function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) return isPrivateIPv4(ip);
  if (isIP(ip) === 6) {
    const normalized = ip.toLowerCase();
    const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIPv4(mapped[1]);
    return normalized === "::" || normalized === "::1" || normalized.startsWith("fc") || normalized.startsWith("fd") || /^fe[89ab]/.test(normalized) || normalized.startsWith("2001:db8:");
  }
  return true;
}
export async function guardedHttpRequest(request: HttpRequest): Promise<unknown> {
  let url: URL;
  try { url = new URL(request.url); } catch { throw new Error("La URL de destino no es válida."); }
  if (!(["http:", "https:"].includes(url.protocol)) || url.username || url.password) throw new Error("Solo se permiten direcciones HTTP o HTTPS sin credenciales incrustadas.");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (["localhost", "localhost.", "metadata.google.internal"].includes(host) || host.endsWith(".localhost") || host.endsWith(".local")) throw new Error("Se bloquearon las solicitudes a equipos locales o servicios de metadatos.");
  let addresses: { address: string }[];
  try { addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true }); }
  catch { throw new Error("No se pudo resolver el dominio del servicio de destino."); }
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) throw new Error("Se bloquearon las solicitudes a direcciones de red privadas o reservadas.");
  let response: Response;
  try { response = await fetch(url, { method: request.method, headers: request.headers, body: request.body === undefined ? undefined : JSON.stringify(request.body), redirect: "manual", signal: AbortSignal.timeout(10_000) }); }
  catch (error) { throw new Error(error instanceof Error && error.name === "TimeoutError" ? "La solicitud HTTP superó el límite de 10 segundos." : "No se pudo conectar con el servicio HTTP de destino."); }
  if (response.status >= 300 && response.status < 400) throw new Error("Las redirecciones están desactivadas para las solicitudes salientes.");
  const text = await response.text(); let data: unknown = text;
  try { data = text ? JSON.parse(text) : null; } catch { /* Preserve text bodies. */ }
  if (!response.ok) throw new Error(`La solicitud HTTP devolvió ${response.status}: ${typeof data === "string" ? data.slice(0, 300) : JSON.stringify(data).slice(0, 300)}`);
  return { status: response.status, body: data };
}
export async function processExecution(store: Store, executionId: string): Promise<void> {
  const record = await store.getExecution(executionId);
  if (!record) throw new Error(`No se encontró la ejecución ${executionId}.`);
  await store.updateExecution(executionId, { status: "running", updatedAt: new Date().toISOString() });
  const flow = record.flowSnapshot ?? await store.getFlow(record.flowId);
  if (!flow) { await store.updateExecution(executionId, { status: "failed", error: "No se encontró la definición del flujo.", updatedAt: new Date().toISOString() }); return; }
  try {
    const run = await executeFlow(flow as FlowDefinition, record.payload, { httpRequest: guardedHttpRequest, onNodeResult: async (result) => {
      const latest = await store.getExecution(executionId); const results = latest?.results ?? [];
      const index = results.findIndex((item) => item.nodeId === result.nodeId);
      if (index < 0) results.push(result); else results[index] = result;
      await store.updateExecution(executionId, { results, updatedAt: new Date().toISOString() });
    }});
    await store.updateExecution(executionId, { status: "succeeded", output: run.output, results: run.results, updatedAt: new Date().toISOString() });
  } catch (error) {
    const latest = await store.getExecution(executionId);
    const partial = (error as { results?: typeof latest extends { results: infer R } ? R : never }).results;
    await store.updateExecution(executionId, { status: "failed", results: (partial as typeof latest extends { results: infer R } ? R : never) ?? latest?.results ?? [], error: error instanceof Error ? error.message : String(error), updatedAt: new Date().toISOString() });
  }
}
