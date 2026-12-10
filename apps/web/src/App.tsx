import { useCallback, useEffect, useMemo, useState } from "react";

type NodeType = "webhook" | "transform" | "http";
type FlowNode = { id: string; type: NodeType; name: string; config?: Record<string, unknown> };
type Flow = { id: string; name: string; active: boolean; nodes: FlowNode[]; edges: { source: string; target: string }[] };
type Run = { id: string; flowId: string; flowName: string; status: "queued" | "running" | "succeeded" | "failed"; payload: unknown; output?: unknown; results: { nodeId: string; nodeName: string; status: string; startedAt: string; finishedAt?: string; input?: unknown; output?: unknown; error?: string }[]; error?: string; createdAt: string };
const icons: Record<NodeType, string> = { webhook: "⌁", transform: "✳", http: "↗" };
const typeLabels: Record<NodeType, string> = { webhook: "DISPARADOR", transform: "TRANSFORMACIÓN", http: "SOLICITUD HTTP" };
const statusLabels: Record<Run["status"], string> = { queued: "En cola", running: "En curso", succeeded: "Completada", failed: "Fallida" };
const examplePayload = { event: "pedido.creado", order: { id: "PED-2048", total: 84.5 }, customer: { email: "hola@ejemplo.es" } };
function labelStatus(status: string) { return statusLabels[status as Run["status"]] ?? status; }
async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...options, headers: { "content-type": "application/json", ...options?.headers } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? `La solicitud falló (${response.status})`);
  return data as T;
}
function formatDate(value?: string) { return value ? new Date(value).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—"; }

export default function App() {
  const [flow, setFlow] = useState<Flow | null>(null);
  const [selected, setSelected] = useState("");
  const [runs, setRuns] = useState<Run[]>([]);
  const [selectedRun, setSelectedRun] = useState("");
  const [page, setPage] = useState<"builder" | "runs">("builder");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [httpDraft, setHttpDraft] = useState("");
  const [mappingDraft, setMappingDraft] = useState("");
  const [configError, setConfigError] = useState("");
  const selectedNode = flow?.nodes.find((node) => node.id === selected);
  const activeRun = runs.find((run) => run.id === selectedRun) ?? runs[0];

  const refresh = useCallback(async () => {
    try {
      const [flowsResult, runsResult] = await Promise.all([api<Flow[]>("/api/flows"), api<Run[]>("/api/executions")]);
      if (flowsResult.length) setFlow((current) => current && current.id === flowsResult[0].id ? current : flowsResult[0]);
      setRuns(runsResult);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se puede conectar con la API"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); const timer = window.setInterval(() => { void refresh(); }, 2500); return () => window.clearInterval(timer); }, [refresh]);
  useEffect(() => { if (flow && !selected) setSelected(flow.nodes[0]?.id ?? ""); }, [flow, selected]);
  useEffect(() => {
    if (selectedNode?.type === "http") { const conf = selectedNode.config ?? {}; setHttpDraft(JSON.stringify({ url: conf.url ?? "", method: conf.method ?? "POST", headers: conf.headers ?? { "content-type": "application/json" }, body: conf.body ?? {} }, null, 2)); }
    if (selectedNode?.type === "transform") setMappingDraft(JSON.stringify(selectedNode.config?.mapping ?? {}, null, 2));
    setConfigError("");
  }, [selectedNode?.id]);

  function updateNode(id: string, update: (node: FlowNode) => FlowNode) { setFlow((current) => current ? { ...current, nodes: current.nodes.map((node) => node.id === id ? update(node) : node) } : current); }
  function addNode(type: "transform" | "http", afterId?: string) {
    if (!flow) return;
    const id = `${type}-${Math.random().toString(36).slice(2, 7)}`;
    const node: FlowNode = type === "transform" ? { id, type, name: "Nueva transformación", config: { mapping: { value: "{{event}}" } } } : { id, type, name: "Nueva solicitud HTTP", config: { url: "https://api.example.com/endpoint", method: "POST", headers: { "content-type": "application/json" }, body: {} } };
    const index = afterId ? flow.nodes.findIndex((item) => item.id === afterId) + 1 : flow.nodes.length;
    const nodes = [...flow.nodes.slice(0, index), node, ...flow.nodes.slice(index)]; setFlow({ ...flow, nodes, edges: nodes.slice(1).map((item, edgeIndex) => ({ source: nodes[edgeIndex].id, target: item.id })) }); setSelected(id);
  }
  function removeNode(id: string) {
    if (!flow || flow.nodes.find((node) => node.id === id)?.type === "webhook") return;
    const nodes = flow.nodes.filter((node) => node.id !== id); setFlow({ ...flow, nodes, edges: nodes.slice(1).map((node, index) => ({ source: nodes[index].id, target: node.id })) }); setSelected(nodes.at(-1)?.id ?? "");
  }
  async function saveFlow() {
    if (!flow) return;
    setSaving(true); setError("");
    try { const saved = await api<Flow>("/api/flows", { method: "POST", body: JSON.stringify(flow) }); setFlow(saved); setNotice("Flujo guardado"); window.setTimeout(() => setNotice(""), 2400); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar el flujo"); }
    finally { setSaving(false); }
  }
  async function toggleActive() {
    if (!flow) return;
    try { const updated = await api<Flow>(`/api/flows/${flow.id}`, { method: "PATCH", body: JSON.stringify({ active: !flow.active }) }); setFlow(updated); setNotice(updated.active ? "Flujo activado" : "Flujo pausado"); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo actualizar el flujo"); }
  }
  async function runFlow() {
    if (!flow) return;
    setError("");
    try { const result = await api<{ executionId: string }>(`/api/webhooks/${flow.id}`, { method: "POST", body: JSON.stringify(examplePayload) }); setSelectedRun(result.executionId); setPage("runs"); setNotice("Evento de prueba enviado"); void refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo iniciar la ejecución"); }
  }
  async function retryRun(run: Run) {
    setError("");
    try { const result = await api<{ executionId: string }>(`/api/executions/${run.id}/retry`, { method: "POST" }); setSelectedRun(result.executionId); setNotice("Reintento creado como una nueva ejecución. La petición HTTP podría repetirse."); void refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo reintentar la ejecución"); }
  }
  function applyConfig() {
    if (!selectedNode) return;
    try {
      if (selectedNode.type === "transform") { const mapping = JSON.parse(mappingDraft); if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) throw new Error("El mapeo debe ser un objeto JSON"); updateNode(selectedNode.id, (node) => ({ ...node, config: { ...node.config, mapping } })); }
      else if (selectedNode.type === "http") { const parsed = JSON.parse(httpDraft) as Record<string, unknown>; updateNode(selectedNode.id, (node) => ({ ...node, config: { ...node.config, ...parsed } })); }
      setConfigError(""); setNotice("Configuración del nodo aplicada");
    } catch (cause) { setConfigError(cause instanceof Error ? cause.message : "La configuración debe ser JSON válido"); }
  }
  const successCount = useMemo(() => runs.filter((run) => run.status === "succeeded").length, [runs]);
  if (loading && !flow) return <div className="boot"><span className="brand-mark">ϟ</span><span>Iniciando el espacio de trabajo…</span></div>;
  if (!flow) return <div className="boot"><span className="brand-mark">ϟ</span><span>{error || "No hay ningún flujo disponible"}</span><button className="button button-quiet" onClick={() => void refresh()}>Reintentar conexión</button></div>;

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">ϟ</div><span>flux<span className="brand-dot">.</span></span><span className="workspace-pill">ESTUDIO</span></div>
      <div className="workspace-switch"><div className="avatar">N</div><div className="workspace-copy"><strong>Laboratorio Flux</strong><span>Espacio de trabajo</span></div><span className="chevron">⌄</span></div>
      <div className="side-label">ESPACIO DE TRABAJO</div>
      <button className={`nav-item ${page === "builder" ? "active" : ""}`} onClick={() => setPage("builder")}><span className="nav-icon">◈</span> Editor de flujos <span className="nav-key">⌘ 1</span></button>
      <button className={`nav-item ${page === "runs" ? "active" : ""}`} onClick={() => setPage("runs")}><span className="nav-icon">◷</span> Ejecuciones <span className="count-badge">{runs.length}</span></button>
      <div className="side-label side-label-gap">PROYECTO</div>
      <button className="project-row"><span className="project-dot" /> Entrada de pedidos <span className="more">···</span></button>
      <div className="sidebar-spacer" />
      <div className="plan-card"><div className="plan-top"><span>ACCESO ANTICIPADO</span><span className="plan-spark">✦</span></div><strong>Automatiza sin límites.</strong><p>Tu espacio de automatización está listo para crecer.</p><div className="plan-progress"><i /></div><small>{successCount} ejecuciones correctas en esta sesión</small></div>
      <button className="profile-row"><div className="avatar profile-avatar">JD</div><div className="workspace-copy"><strong>Manuel Casimiro Carrasco</strong><span>Desarrollador</span></div><span className="chevron">···</span></button>
    </aside>

    <main className="main-area">
      <header className="topbar"><div className="breadcrumbs"><span>Espacio de trabajo</span><b>/</b><span>Flujos</span><b>/</b><strong>{flow.name}</strong></div><div className="top-actions"><div className="system-status"><i /> Todos los sistemas funcionan</div><button className="icon-button" title="Notificaciones">♧<i className="notification-dot" /></button><div className="top-divider" /><button className="help-button">? <span>Ayuda</span></button></div></header>
      {error && <div className="toast toast-error"><span>!</span>{error}<button onClick={() => setError("")}>×</button></div>}
      {notice && <div className="toast"><span>✓</span>{notice}<button onClick={() => setNotice("")}>×</button></div>}
      <section className="content-wrap">
        <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> AUTOMATIZACIÓN / FLUJO</div><h1>{page === "builder" ? flow.name : "Historial de ejecuciones"}<span className="heading-period">.</span></h1><p>{page === "builder" ? "Diseña, configura y publica un flujo de eventos fiable." : "Consulta cada paso, carga y resultado de tu flujo."}</p></div><div className="heading-art" aria-hidden="true" /></div>
        <div className="toolbar"><div className="tab-switch"><button onClick={() => setPage("builder")} className={page === "builder" ? "selected" : ""}><span>◇</span> Editor</button><button onClick={() => setPage("runs")} className={page === "runs" ? "selected" : ""}><span>◷</span> Ejecuciones <em>{runs.length}</em></button></div><div className="toolbar-actions"><span className="saved-indicator"><i /> Borrador en el editor</span><button className="button button-quiet" onClick={() => void saveFlow()} disabled={saving}>{saving ? "Guardando…" : "Guardar cambios"}</button><button className="button button-primary" onClick={() => void runFlow()}><span>▶</span> Probar flujo</button></div></div>

        {page === "builder" ? <div className="builder-layout">
          <section className="canvas-panel">
            <div className="canvas-top"><div><strong>Lienzo visual</strong><span>Conecta nodos para crear tu flujo</span></div><div className="canvas-tools"><button className="add-canvas-node" onClick={() => addNode("transform")} title="Añadir transformación">+ Transformación</button><button className="add-canvas-node" onClick={() => addNode("http")} title="Añadir solicitud HTTP">+ HTTP</button><i /><button title="Alejar">−</button><span>100%</span><button title="Acercar">+</button><i /><button title="Ajustar al lienzo">⛶</button></div></div>
            <div className="canvas-grid"><div className="canvas-watermark">FLUX <span>ESTUDIO / 01</span></div>
              <div className="node-list">{flow.nodes.map((node, index) => <div className="node-wrap" key={node.id}>
                <button className={`flow-node ${selected === node.id ? "node-selected" : ""}`} onClick={() => setSelected(node.id)}>
                  <span className={`node-symbol symbol-${node.type}`}>{icons[node.type]}</span><span className="node-info"><span className="node-kicker">{typeLabels[node.type]}</span><strong>{node.name}</strong><small>{node.type === "webhook" ? "POST /api/webhooks/…" : node.type === "transform" ? `${Object.keys((node.config?.mapping as object) ?? {}).length} campos asignados` : `${String(node.config?.method ?? "POST")} · ${String(node.config?.url ?? "Configura la URL")}`}</small></span>
                  <span className={`node-check ${node.type === "webhook" ? "check-live" : ""}`}>{node.type === "webhook" ? "⌁" : index === flow.nodes.length - 1 ? "↗" : "✓"}</span>
                </button>
                {index < flow.nodes.length - 1 && <div className="connector"><span /><button title="Añadir transformación" onClick={() => addNode("transform", node.id)}>+</button><span /></div>}
              </div>)}</div>
              <div className="canvas-hint"><span>⌘</span> Selecciona un nodo para configurarlo <i /> Añade pasos con +</div>
            </div>
            <div className="canvas-bottom"><div className="mini-avatars"><span>J</span><span>F</span></div><span>Flujo de ejemplo · entorno local</span><button onClick={() => void toggleActive()} className={`live-toggle ${flow.active ? "is-live" : ""}`}><i />{flow.active ? "Activo" : "Pausado"}<span className="toggle-track"><b /></span></button></div>
          </section>

          <aside className="inspector">
            <div className="inspector-head"><div><span className="inspector-icon">{selectedNode ? icons[selectedNode.type] : "✳"}</span><div><strong>{selectedNode?.name ?? "Configuración del nodo"}</strong><small>{selectedNode ? typeLabels[selectedNode.type] : "Selecciona un nodo"}</small></div></div><button onClick={() => selectedNode && removeNode(selectedNode.id)} disabled={!selectedNode || selectedNode.type === "webhook"} title="Eliminar nodo">⌫</button></div>
            <div className="inspector-content">{selectedNode ? <>
              <label className="field-label">NOMBRE DEL NODO</label><input className="text-field" value={selectedNode.name} onChange={(event) => updateNode(selectedNode.id, (node) => ({ ...node, name: event.target.value }))} />
              <div className="field-separator" />
              {selectedNode.type === "webhook" ? <><label className="field-label">PUNTO DE ENTRADA DEL WEBHOOK</label><div className="endpoint-field"><span>POST</span><code>/api/webhooks/{flow.id}</code><button onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}/api/webhooks/${flow.id}`)}>⧉</button></div><p className="field-help">Envía una carga JSON a esta URL para iniciar el flujo.</p><div className="payload-preview"><div className="payload-title"><span>CARGA RECIBIDA</span><i>JSON</i></div><pre>{JSON.stringify(examplePayload, null, 2)}</pre></div></> : selectedNode.type === "transform" ? <><label className="field-label">MAPEO DE CAMPOS <span>JSON</span></label><textarea className="code-field" value={mappingDraft} onChange={(event) => setMappingDraft(event.target.value)} spellCheck={false} /><button className="button button-quiet apply-button" onClick={applyConfig}>Aplicar mapeo</button><p className="field-help">Usa <code>{"{{path.to.value}}"}</code> para leer valores de la carga recibida. No se ejecuta código arbitrario.</p></> : <><label className="field-label">CONFIGURACIÓN DE LA SOLICITUD <span>JSON</span></label><textarea className="code-field code-tall" value={httpDraft} onChange={(event) => setHttpDraft(event.target.value)} spellCheck={false} /><button className="button button-quiet apply-button" onClick={applyConfig}>Aplicar configuración</button><p className="field-help">Las solicitudes salientes se limitan a destinos HTTP(S) públicos. Este MVP todavía no gestiona credenciales.</p></>}
              {configError && <p className="config-error">{configError}</p>}
              <div className="field-separator" /><div className="advanced-row"><span><i className="pulse-dot" /> Tiempo límite del paso</span><strong>10 s</strong></div><div className="advanced-row"><span><i className="pulse-dot muted" /> Reintentos automáticos</span><strong>Desactivados</strong></div>
            </> : <div className="empty-inspector">Selecciona un nodo del lienzo para consultar su configuración.</div>}</div>
            <div className="inspector-footer"><button className="button button-primary full-button" onClick={() => void saveFlow()} disabled={saving}>Guardar cambios del nodo <span>→</span></button><small>El flujo se valida antes de guardarlo.</small></div>
          </aside>
        </div> : <div className="runs-layout">
          <section className="runs-list"><div className="runs-toolbar"><div><strong>Ejecuciones recientes</strong><span>{runs.length} en total · actualización automática</span></div><button className="button button-quiet" onClick={() => void refresh()}>↻ Actualizar</button></div>
            {runs.length === 0 ? <div className="empty-state"><div className="empty-symbol">◷</div><strong>Todavía no hay ejecuciones</strong><p>Envía un evento de prueba para ver aquí el resultado de cada nodo.</p><button className="button button-primary" onClick={() => void runFlow()}>Ejecutar evento de prueba →</button></div> : <div className="run-table"><div className="run-table-head"><span>EJECUCIÓN</span><span>ESTADO</span><span>INICIO</span><span>DURACIÓN</span></div>{runs.map((run) => <button className={`run-row ${selectedRun === run.id ? "run-selected" : ""}`} key={run.id} onClick={() => setSelectedRun(run.id)}><span className="run-id"><i className={`status-dot status-${run.status}`} /><strong>{run.id.slice(0, 8)}</strong><small>{run.flowName}</small></span><span><em className={`status-pill pill-${run.status}`}>{labelStatus(run.status)}</em></span><span>{formatDate(run.createdAt)}</span><span>{run.results.length} pasos <b>→</b></span></button>)}</div>}
          </section>
          <aside className="run-detail"><div className="inspector-head"><div><span className="inspector-icon">◷</span><div><strong>Detalles de la ejecución</strong><small>{activeRun ? activeRun.id.slice(0, 14) : "Selecciona una ejecución"}</small></div></div><span className="live-label"><i /> EN VIVO</span></div>{activeRun ? <div className="run-detail-content"><div className="detail-status"><span className={`status-pill pill-${activeRun.status}`}>{labelStatus(activeRun.status)}</span><span>{formatDate(activeRun.createdAt)}</span></div>{activeRun.error && <div className="run-error">{activeRun.error}</div>}{activeRun.status === "failed" && <button className="button button-quiet retry-run" onClick={() => void retryRun(activeRun)}>↻ Reintentar como nueva ejecución</button>}<div className="timeline">{activeRun.results.map((result, index) => <div className="timeline-item" key={result.nodeId}><div className={`timeline-dot ${result.status === "failed" ? "failed" : result.status === "succeeded" ? "done" : "pending"}`}>{result.status === "succeeded" ? "✓" : result.status === "failed" ? "!" : index + 1}</div><div className="timeline-body"><div className="timeline-heading"><strong>{result.nodeName}</strong><span>{labelStatus(result.status)}</span></div><small>{formatDate(result.startedAt)}</small>{result.error ? <pre className="result-code result-error">{result.error}</pre> : result.output !== undefined ? <pre className="result-code">{JSON.stringify(result.output, null, 2)}</pre> : null}</div></div>)}{activeRun.status === "queued" || activeRun.status === "running" ? <div className="waiting-run"><i /> Esperando el siguiente paso…</div> : null}</div><div className="payload-preview detail-payload"><div className="payload-title"><span>CARGA DEL DISPARADOR</span><i>JSON</i></div><pre>{JSON.stringify(activeRun.payload, null, 2)}</pre></div></div> : <div className="empty-inspector">Selecciona una ejecución para ver los resultados de sus nodos y la carga recibida.</div>}</aside>
        </div>}
        <footer className="site-footer"><div className="footer-brand"><span className="footer-mark">ϟ</span><strong>flux<span>.</span></strong><small>Automatiza lo que conecta tus herramientas.</small></div><div className="footer-links"><a href="https://github.com/urukaisk-maker/motor-urukais" target="_blank" rel="noreferrer">GitHub <span>↗</span></a><a href="https://github.com/urukaisk-maker/motor-urukais/blob/master/docs/architecture.md" target="_blank" rel="noreferrer">Arquitectura</a><a href="https://github.com/urukaisk-maker/motor-urukais/blob/master/docs/security.md" target="_blank" rel="noreferrer">Seguridad</a></div><span className="footer-copy">© 2026 Manuel Casimiro Carrasco <i /> Automatiza con claridad.</span></footer>
      </section>
    </main>
  </div>;
}
