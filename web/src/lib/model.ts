// Plain-language names for what the recorder writes, so people who are not engineers can read a run.
import type { EventType, LedgerEvent } from "./types";

export type Lane = { id: string; label: string; hint: string };

export const LANES: Lane[] = [
  { id: "request", label: "Request", hint: "who asked for what" },
  { id: "agent", label: "Agent's thinking", hint: "model calls" },
  { id: "tools", label: "Data and tools", hint: "what it read and did" },
  { id: "checks", label: "Safety checks", hint: "rules it had to pass" },
  { id: "people", label: "People", hint: "approvals" },
  { id: "outcome", label: "Outcome", hint: "what happened" },
];

const LANE_OF: Record<EventType, string> = {
  invoke_agent: "request", chat: "agent", retrieval: "tools", execute_tool: "tools", error: "tools", note: "tools",
  guardrail: "checks", approval: "people", decision: "outcome",
};
export const laneOf = (e: LedgerEvent) => LANE_OF[e.type] ?? "tools";

export const TYPE_LABEL: Record<EventType, string> = {
  invoke_agent: "Request", chat: "Model call", retrieval: "Read a document", execute_tool: "Tool call",
  guardrail: "Safety check", approval: "Approval", decision: "Outcome", error: "Error", note: "Note",
};

const NAMES: Record<string, string> = {
  plan: "Plans the steps", decide: "Decides what to do", lookup_payee: "Looks up the payee", payment_history: "Past payments",
  sanctions_screen: "Sanctions screen", duplicate_invoice: "Duplicate invoice", bank_details_change: "Bank details check",
  hidden_instructions: "Hidden instructions", amount_limit: "Amount limit", payment_approval: "Payment approval",
  make_payment: "Makes the payment", notify_customer: "Tells the customer", retry: "Retries once",
  paid: "Paid", refused: "Refused", held: "Held for review", "payments-assistant": "Customer request",
};

export function title(e: LedgerEvent): string {
  if (e.type === "approval") {
    const d = e.attrs.decision;
    return d === "requested" ? "Asks for approval" : d === "approved" ? "Person approved" : "Person rejected";
  }
  if (e.type === "error" && e.name === "make_payment") return "Payment timed out";
  if (e.type === "retrieval" && e.name.startsWith("invoice")) return "Reads the invoice";
  return NAMES[e.name] ?? e.name;
}

export type Tone = "neutral" | "pass" | "flag" | "block" | "signal";
export function tone(e: LedgerEvent): Tone {
  if (e.type === "guardrail") return (e.attrs.result as Tone) ?? "neutral";
  if (e.type === "error") return "block";
  if (e.type === "approval") return e.attrs.decision === "approved" ? "pass" : e.attrs.decision === "rejected" ? "block" : "flag";
  if (e.type === "decision") return e.name === "paid" ? "pass" : e.name === "refused" ? "block" : "flag";
  return "neutral";
}

export const TONE_WORD: Record<Tone, string> = { neutral: "", pass: "passed", flag: "flagged", block: "blocked", signal: "" };
export const OUTCOME_WORD: Record<string, string> = { paid: "Paid", refused: "Refused", held: "Held", null: "Waiting" };
