import pg from "pg";
import type { FlowDefinition, NodeResult } from "@flux/engine";
const { Pool } = pg;
export interface ExecutionRecord { id: string; flowId: string; flowName: string; flowSnapshot: FlowDefinition; status: "queued" | "running" | "succeeded" | "failed"; payload: unknown; output?: unknown; results: NodeResult[]; error?: string; createdAt: string; updatedAt: string }
interface Store { init(): Promise<void>; close(): Promise<void>; listFlows(): Promise<FlowDefinition[]>; getFlow(id: string): Promise<FlowDefinition | undefined>; saveFlow(flow: FlowDefinition): Promise<void>; createExecution(record: ExecutionRecord): Promise<void>; getExecution(id: string): Promise<ExecutionRecord | undefined>; listExecutions(): Promise<ExecutionRecord[]>; updateExecution(id: string, patch: Partial<ExecutionRecord>): Promise<void> }
export function createStore(connectionString?: string): Store {
  if (!connectionString) {
    const flows = new Map<string, FlowDefinition>(); const executions = new Map<string, ExecutionRecord>();
    return {
      async init() {}, async close() {}, async listFlows() { return [...flows.values()]; }, async getFlow(id) { return flows.get(id); }, async saveFlow(flow) { flows.set(flow.id, flow); },
      async createExecution(record) { executions.set(record.id, record); }, async getExecution(id) { return executions.get(id); }, async listExecutions() { return [...executions.values()].sort((a,b) => b.createdAt.localeCompare(a.createdAt)); },
      async updateExecution(id, patch) { const record = executions.get(id); if (record) executions.set(id, { ...record, ...patch }); }
    };
  }
  const pool = new Pool({ connectionString, max: 10 });
  return {
    async init() {
      await pool.query(`CREATE TABLE IF NOT EXISTS flows (id text PRIMARY KEY, definition jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
        CREATE TABLE IF NOT EXISTS executions (id text PRIMARY KEY, flow_id text NOT NULL, flow_name text NOT NULL, flow_snapshot jsonb, status text NOT NULL, payload jsonb NOT NULL, output jsonb, results jsonb NOT NULL DEFAULT '[]', error text, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL);
        ALTER TABLE executions ADD COLUMN IF NOT EXISTS flow_snapshot jsonb;
        UPDATE executions e SET flow_snapshot=f.definition FROM flows f WHERE e.flow_snapshot IS NULL AND e.flow_id=f.id;`);
    }, async close() { await pool.end(); },
    async listFlows() { const result = await pool.query("SELECT definition FROM flows ORDER BY updated_at DESC"); return result.rows.map((row) => row.definition as FlowDefinition); },
    async getFlow(id) { const result = await pool.query("SELECT definition FROM flows WHERE id=$1", [id]); return result.rows[0]?.definition as FlowDefinition | undefined; },
    async saveFlow(flow) { await pool.query("INSERT INTO flows(id,definition,updated_at) VALUES($1,$2,now()) ON CONFLICT(id) DO UPDATE SET definition=EXCLUDED.definition,updated_at=now()", [flow.id, JSON.stringify(flow)]); },
    async createExecution(record) { await pool.query("INSERT INTO executions(id,flow_id,flow_name,flow_snapshot,status,payload,output,results,error,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)", [record.id, record.flowId, record.flowName, JSON.stringify(record.flowSnapshot), record.status, JSON.stringify(record.payload), record.output === undefined ? null : JSON.stringify(record.output), JSON.stringify(record.results), record.error ?? null, record.createdAt, record.updatedAt]); },
    async getExecution(id) { const result = await pool.query("SELECT * FROM executions WHERE id=$1", [id]); return result.rows[0] ? fromRow(result.rows[0]) : undefined; },
    async listExecutions() { const result = await pool.query("SELECT * FROM executions ORDER BY created_at DESC LIMIT 50"); return result.rows.map(fromRow); },
    async updateExecution(id, patch) {
      const current = await this.getExecution(id); if (!current) return; const next = { ...current, ...patch };
      await pool.query("UPDATE executions SET status=$2,output=$3,results=$4,error=$5,updated_at=$6 WHERE id=$1", [id, next.status, next.output === undefined ? null : JSON.stringify(next.output), JSON.stringify(next.results), next.error ?? null, next.updatedAt]);
    }
  };
}
function fromRow(row: Record<string, unknown>): ExecutionRecord { return { id: String(row.id), flowId: String(row.flow_id), flowName: String(row.flow_name), flowSnapshot: row.flow_snapshot as FlowDefinition, status: row.status as ExecutionRecord["status"], payload: row.payload, output: row.output ?? undefined, results: row.results as NodeResult[], error: row.error ? String(row.error) : undefined, createdAt: new Date(row.created_at as string).toISOString(), updatedAt: new Date(row.updated_at as string).toISOString() }; }
