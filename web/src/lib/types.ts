export type EventType =
  | "invoke_agent" | "chat" | "retrieval" | "execute_tool" | "guardrail" | "approval" | "decision" | "error" | "note";

export type LedgerEvent = {
  run_id: string;
  seq: number;
  ts: string;
  type: EventType;
  name: string;
  actor: string;
  parent: number | null;
  uses: number[];
  attrs: Record<string, string | number | boolean>;
  input_ref: string | null;
  output_ref: string | null;
  input_preview: string | null;
  output_preview: string | null;
  prev_hash: string;
  hash: string;
};

export type Checkpoint = { run_id?: string; upto_seq: number; root: string; sig?: string | null; key_id?: string | null; ts: string };

export type Run = {
  run_id: string;
  agent: string;
  version: string;
  started_at: string;
  ended_at?: string | null;
  status: string;
  outcome?: string | null;
  labels: Record<string, string>;
  events?: number;
  approvals?: number;
  flags?: number;
  blocks?: number;
  errors?: number;
  tokens?: number;
  cost_micros?: number;
  head_hash?: string;
  started_ms?: number;
};

export type Verification = {
  ok: boolean;
  checked: number;
  first_bad_seq: number | null;
  reason: string | null;
  checkpoints: { upto_seq: number; root_ok: boolean | null; sig_ok: boolean | null }[];
};

export type RunDetail = { run: Run; events: LedgerEvent[]; checkpoints: Checkpoint[]; blobs?: Record<string, string>; verification?: Verification };

export type Scenario = { id: string; title: string; summary: string; amount: number; currency: string; needs_approval: boolean };

export type Stats = {
  totals: { runs: number; events: number; cost_micros: number; tokens: number; approvals: number; first: string; last: string };
  by_day: { day: string; outcome: string; n: number }[];
  by_outcome: { outcome: string; n: number }[];
  by_version: { version: string; runs: number; first: string; last: string }[];
  policy_hits: { policy: string; result: string; n: number }[];
  oversight_gaps: { run_id: string; version: string; started_at: string }[];
  approval_wait_median_ms: number | null;
  approvals_decided: number;
};

export type QueryResult = { columns: string[]; rows: (string | number | null)[][]; sql: string; params: unknown[]; count: number; limit_hit: boolean };

export type Control = { id: string; framework: string; ref: string; title: string; evidence: string; supported?: boolean };

export type Evidence = {
  run: Run;
  verification: Verification;
  checkpoints: Checkpoint[];
  summary: { events: number; first_event: string; last_event: string; outcome: string | null; models: string[]; tools: string[]; retention_days: number };
  safety_checks: Brief[];
  approvals: Brief[];
  errors: Brief[];
  decision: Brief | null;
  lineage: number[];
  controls: Control[];
  disclaimer: string;
};
export type Brief = { seq: number; ts: string; name: string; actor: string; attrs: LedgerEvent["attrs"]; output_preview: string | null; hash: string };
