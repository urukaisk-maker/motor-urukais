export type NodeType = "webhook" | "transform" | "http";
export type JsonRecord = Record<string, unknown>;
export interface FlowNode {
  id: string;
  type: NodeType;
  name: string;
  config?: JsonRecord;
}
export interface FlowEdge { id?: string; source: string; target: string }
export interface FlowDefinition { id: string; name: string; active: boolean; nodes: FlowNode[]; edges: FlowEdge[] }
export interface NodeResult { nodeId: string; nodeName: string; status: "running" | "succeeded" | "failed"; startedAt: string; finishedAt?: string; input?: unknown; output?: unknown; error?: string }
export interface HttpRequest { url: string; method: string; headers: Record<string, string>; body?: unknown }
export type HttpExecutor = (request: HttpRequest) => Promise<unknown>;
export interface RunOptions { onNodeResult?: (result: NodeResult) => Promise<void> | void; httpRequest?: HttpExecutor }

const nodeTypes = new Set<NodeType>(["webhook", "transform", "http"]);

export function validateFlow(flow: Pick<FlowDefinition, "nodes" | "edges">): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  if (!Array.isArray(flow.nodes) || flow.nodes.length === 0) return ["Cada flujo debe contener al menos un nodo."];
  for (const node of flow.nodes) {
    if (!node.id?.trim()) errors.push("Cada nodo debe tener un ID no vacío.");
    else if (ids.has(node.id)) errors.push(`El ID del nodo está duplicado: ${node.id}.`);
    ids.add(node.id);
    if (!nodeTypes.has(node.type)) errors.push(`El nodo ${node.id} tiene un tipo no admitido.`);
    if (!node.name?.trim()) errors.push(`El nodo ${node.id} necesita un nombre.`);
  }
  const starts = flow.nodes.filter((node) => node.type === "webhook");
  if (starts.length !== 1) errors.push("Cada flujo debe tener exactamente un disparador webhook.");
  const indegree = new Map(flow.nodes.map((node) => [node.id, 0]));
  const adjacency = new Map(flow.nodes.map((node) => [node.id, [] as string[]]));
  const edgeKeys = new Set<string>();
  for (const edge of flow.edges ?? []) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) { errors.push(`La conexión hace referencia a un nodo desconocido: ${edge.source} → ${edge.target}.`); continue; }
    if (edge.source === edge.target) { errors.push(`El nodo ${edge.source} no puede conectarse consigo mismo.`); continue; }
    const key = `${edge.source}->${edge.target}`;
    if (edgeKeys.has(key)) { errors.push(`La conexión está duplicada: ${key}.`); continue; }
    edgeKeys.add(key);
    adjacency.get(edge.source)!.push(edge.target);
    indegree.set(edge.target, indegree.get(edge.target)! + 1);
  }
  if (starts[0] && indegree.get(starts[0].id) !== 0) errors.push("El disparador webhook no puede tener conexiones entrantes.");
  for (const node of flow.nodes) {
    if ((adjacency.get(node.id)?.length ?? 0) > 1) errors.push(`El nodo ${node.name} tiene varias conexiones salientes; las ramas no están admitidas.`);
  }
  const reachable = new Set<string>();
  const pending = starts[0] ? [starts[0].id] : [];
  while (pending.length) {
    const id = pending.pop()!;
    if (reachable.has(id)) continue;
    reachable.add(id);
    pending.push(...(adjacency.get(id) ?? []));
  }
  for (const node of flow.nodes) if (!reachable.has(node.id)) errors.push(`No se puede llegar al nodo ${node.name} desde el disparador webhook.`);
  for (const node of flow.nodes.filter((item) => item.type !== "webhook")) {
    if (indegree.get(node.id) !== 1) errors.push(`El nodo ${node.name} debe tener exactamente una conexión entrante.`);
  }
  const queue = [...indegree].filter(([, degree]) => degree === 0).map(([id]) => id);
  let visited = 0;
  while (queue.length) {
    const id = queue.shift()!; visited++;
    for (const target of adjacency.get(id) ?? []) {
      const degree = indegree.get(target)! - 1; indegree.set(target, degree);
      if (degree === 0) queue.push(target);
    }
  }
  if (visited !== flow.nodes.length) errors.push("El flujo contiene un ciclo o nodos desconectados.");
  return [...new Set(errors)];
}

function readPath(value: unknown, path: string): unknown {
  return path.split(".").filter(Boolean).reduce<unknown>((current, part) => current && typeof current === "object" ? (current as JsonRecord)[part] : undefined, value);
}
function resolveTemplate(value: unknown, input: unknown): unknown {
  if (typeof value === "string") {
    const exact = value.match(/^\{\{\s*([\w.$-]+)\s*\}\}$/);
    if (exact) return readPath(input, exact[1]);
    return value.replace(/\{\{\s*([\w.$-]+)\s*\}\}/g, (_match, path: string) => String(readPath(input, path) ?? ""));
  }
  if (Array.isArray(value)) return value.map((entry) => resolveTemplate(entry, input));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as JsonRecord).map(([key, entry]) => [key, resolveTemplate(entry, input)]));
  return value;
}
async function defaultHttpRequest(request: HttpRequest): Promise<unknown> {
  const response = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body === undefined ? undefined : JSON.stringify(request.body), signal: AbortSignal.timeout(10_000) });
  const text = await response.text();
  let data: unknown = text;
  try { data = text ? JSON.parse(text) : null; } catch { /* Keep non-JSON responses as text. */ }
  if (!response.ok) throw new Error(`La solicitud HTTP devolvió ${response.status}: ${typeof data === "string" ? data.slice(0, 300) : JSON.stringify(data).slice(0, 300)}`);
  return { status: response.status, body: data };
}

export async function executeFlow(flow: FlowDefinition, payload: unknown, options: RunOptions = {}): Promise<{ output: unknown; results: NodeResult[] }> {
  const errors = validateFlow(flow);
  if (errors.length) throw new Error(`Flujo no válido: ${errors.join(" ")}`);
  const byId = new Map(flow.nodes.map((node) => [node.id, node]));
  const next = new Map(flow.edges.map((edge) => [edge.source, edge.target]));
  let current = flow.nodes.find((node) => node.type === "webhook")!;
  let value: unknown = payload;
  const results: NodeResult[] = [];
  while (current) {
    const result: NodeResult = { nodeId: current.id, nodeName: current.name, status: "running", startedAt: new Date().toISOString(), input: value };
    await options.onNodeResult?.(result);
    try {
      if (current.type === "transform") {
        const mapping = current.config?.mapping;
        if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) throw new Error("El nodo de transformación necesita un objeto de mapeo.");
        value = resolveTemplate(mapping, value);
      } else if (current.type === "http") {
        const url = resolveTemplate(current.config?.url, value);
        if (typeof url !== "string" || !url) throw new Error("El nodo de solicitud HTTP necesita una URL.");
        const method = String(current.config?.method ?? "POST").toUpperCase();
        if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) throw new Error(`El método HTTP no está admitido: ${method}.`);
        const headers = (resolveTemplate(current.config?.headers ?? {}, value) as Record<string, string>);
        const body = method === "GET" ? undefined : resolveTemplate(current.config?.body ?? value, value);
        value = await (options.httpRequest ?? defaultHttpRequest)({ url, method, headers, body });
      }
      result.status = "succeeded"; result.output = value;
    } catch (error) {
      result.status = "failed"; result.error = error instanceof Error ? error.message : String(error);
      result.finishedAt = new Date().toISOString(); results.push({ ...result }); await options.onNodeResult?.(result);
      throw Object.assign(new Error(result.error), { results });
    }
    result.finishedAt = new Date().toISOString(); results.push({ ...result }); await options.onNodeResult?.(result);
    const target = next.get(current.id);
    current = target ? byId.get(target)! : undefined as never;
  }
  return { output: value, results };
}
