// Re-checks a run in the browser with the same rules as the Python recorder:
// canonical JSON (sorted keys, no spaces, no floats), SHA-256, a hash chain from a
// per-run genesis value, and Merkle roots for checkpoints.
import type { Checkpoint, LedgerEvent, Verification } from "./types";

const FIELDS = ["run_id", "seq", "ts", "type", "name", "actor", "parent", "uses", "attrs", "input_ref",
  "output_ref", "input_preview", "output_preview", "prev_hash"] as const;

export function canonical(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "number") {
    if (!Number.isInteger(v)) throw new TypeError("floats are not allowed in a hashed event");
    return String(v);
  }
  if (typeof v === "string" || typeof v === "boolean") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
}

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));

export async function sha256(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === "string" ? enc.encode(data) : data;
  return hex(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
}

export async function eventHash(e: LedgerEvent): Promise<string> {
  const body: Record<string, unknown> = {};
  for (const k of FIELDS) body[k] = (e as Record<string, unknown>)[k] ?? null;
  return sha256(canonical(body));
}

export async function merkleRoot(hashes: string[]): Promise<string> {
  if (!hashes.length) return sha256("");
  let level: Uint8Array[] = hashes.map(unhex);
  while (level.length > 1) {
    if (level.length % 2) level.push(level[level.length - 1]);
    const next: Uint8Array[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const joined = new Uint8Array(64);
      joined.set(level[i], 0);
      joined.set(level[i + 1], 32);
      next.push(unhex(await sha256(joined)));
    }
    level = next;
  }
  return hex(level[0].buffer as ArrayBuffer);
}

export type BrowserCheck = Verification & { bad: Set<number> };

export async function verifyInBrowser(runId: string, events: LedgerEvent[], checkpoints: Checkpoint[]): Promise<BrowserCheck> {
  let prev = await sha256(`blackbox:${runId}`);
  const hashes: string[] = [];
  const out: BrowserCheck = { ok: true, checked: 0, first_bad_seq: null, reason: null, checkpoints: [], bad: new Set() };
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i];
    let reason: string | null = null;
    if (e.seq !== i) reason = `missing event: expected step ${i}, found ${e.seq}`;
    else if (e.prev_hash !== prev) reason = "link broken: this event does not point at the one before it";
    else if ((await eventHash(e)) !== e.hash) reason = "content changed: the event no longer matches its own hash";
    if (reason) {
      out.ok = false;
      out.first_bad_seq = i;
      out.reason = reason;
      for (let j = i; j < sorted.length; j++) out.bad.add(sorted[j].seq);
      break;
    }
    prev = e.hash;
    hashes.push(e.hash);
    out.checked++;
  }
  for (const cp of checkpoints) {
    const n = cp.upto_seq + 1;
    const rootOk = n <= hashes.length ? (await merkleRoot(hashes.slice(0, n))) === cp.root : false;
    out.checkpoints.push({ upto_seq: cp.upto_seq, root_ok: rootOk, sig_ok: null });
    if (!rootOk) out.ok = false;
  }
  return out;
}
