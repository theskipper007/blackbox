import { Link, useParams } from "react-router-dom";
import { ErrorNote, Loading, Tag, ToneIcon } from "../components/ui";
import { useApi } from "../lib/api";
import { dateTime, time } from "../lib/format";
import { OUTCOME_WORD } from "../lib/model";
import type { Brief, Evidence as E } from "../lib/types";
import { SCEN } from "./Runs";

export function Evidence() {
  const { runId } = useParams();
  const ev = useApi<E>(`/v1/runs/${runId}/evidence`);
  return (
    <div className="mx-auto max-w-[960px] px-4 py-8 sm:px-8">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <Link className="link tap text-sm" to={`/runs/${runId}`}>Back to the run</Link>
        <div className="flex gap-2">
          <a className="btn btn-ghost" href={`/api/v1/runs/${runId}/evidence`}>JSON</a>
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>Print or save as PDF</button>
        </div>
      </div>
      {ev.state === "loading" && <Loading />}
      {ev.state === "error" && <ErrorNote error={ev.error} />}
      {ev.state === "ready" && <Pack e={ev.data} />}
    </div>
  );
}

function Pack({ e }: { e: E }) {
  const v = e.verification;
  const gaps = e.controls.filter((c) => !c.supported);
  return (
    <article className="print-sheet mt-6 rounded-lg border border-rule bg-sheet p-6 sm:p-10">
      <p className="font-mono text-sm text-ink-2">Evidence pack · {e.run.run_id}</p>
      <h1 className="mt-2 font-serif text-[2rem] leading-tight font-semibold">{SCEN[e.run.labels.scenario] ?? e.run.agent}</h1>
      <dl className="mt-6 grid gap-x-8 gap-y-3 sm:grid-cols-2">
        <Item k="Agent" v={`${e.run.agent}, version ${e.run.version}`} />
        <Item k="Outcome" v={OUTCOME_WORD[e.summary.outcome ?? "null"] ?? String(e.summary.outcome)} />
        <Item k="Recorded" v={`${dateTime(e.summary.first_event)} to ${time(e.summary.last_event)} Dubai`} />
        <Item k="Steps" v={String(e.summary.events)} />
        <Item k="Models" v={e.summary.models.join(", ") || "none"} />
        <Item k="Tools" v={e.summary.tools.join(", ") || "none"} />
        <Item k="Retention" v={`${e.summary.retention_days} days, append-only`} />
        <Item k="Head hash" v={e.run.head_hash ?? ""} mono />
      </dl>

      <Section title="Integrity">
        <p className={`flex items-center gap-2 font-medium ${v.ok ? "text-pass" : "text-block"}`}>
          <ToneIcon tone={v.ok ? "pass" : "block"} size={16} />
          {v.ok ? `All ${v.checked} steps re-hashed and every link matches.` : `Broken at step ${v.first_bad_seq}: ${v.reason}`}
        </p>
        <p className="mt-2 text-ink-2">
          {e.checkpoints.length} checkpoint{e.checkpoints.length === 1 ? "" : "s"}:{" "}
          {v.checkpoints.map((c) => `up to step ${c.upto_seq}, root ${c.root_ok ? "matches" : "does not match"}, signature ${c.sig_ok ? "valid" : c.sig_ok === false ? "invalid" : "not checked"}`).join("; ")}.
        </p>
      </Section>

      <Section title="Safety checks">
        <Briefs items={e.safety_checks} kind="check" />
      </Section>
      <Section title="Human oversight">
        {e.approvals.length ? <Briefs items={e.approvals} kind="approval" /> : <p className="text-ink-2">No person was asked to approve anything in this run.</p>}
      </Section>
      {e.errors.length > 0 && (
        <Section title="Errors">
          <Briefs items={e.errors} kind="error" />
        </Section>
      )}
      <Section title="Final decision">
        {e.decision ? (
          <p>
            <span className="font-medium">{OUTCOME_WORD[e.decision.name] ?? e.decision.name}</span>
            {e.decision.output_preview ? `: ${e.decision.output_preview}` : ""}. It rests on steps {e.lineage.join(", ")}.
          </p>
        ) : (
          <p className="text-ink-2">The run has no final decision yet.</p>
        )}
      </Section>

      <Section title="Controls this record supports">
        {gaps.length > 0 && (
          <p className="mb-4 rounded-md border border-block/40 bg-block-wash p-3">
            {gaps.length} control{gaps.length === 1 ? "" : "s"} not supported by this run: {gaps.map((g) => `${g.framework} ${g.ref}`).join(", ")}.
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[0.9375rem]">
            <thead className="text-sm text-ink-2">
              <tr className="border-b border-rule">
                <th className="py-2 pr-4 font-medium">Control</th>
                <th className="hidden py-2 pr-4 font-medium md:table-cell">What it asks</th>
                <th className="py-2 pr-4 font-medium">Evidence in this record</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {e.controls.map((c) => (
                <tr key={c.id} className="border-b border-rule align-top last:border-0">
                  <td className="py-3 pr-4"><span className="font-medium">{c.framework}</span><span className="block text-sm text-ink-2">{c.ref}</span></td>
                  <td className="hidden py-3 pr-4 md:table-cell">{c.title}</td>
                  <td className="py-3 pr-4 text-ink-2">{c.evidence}</td>
                  <td className="py-3">{c.supported ? <Tag tone="pass">supported</Tag> : <Tag tone="block">gap</Tag>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-sm text-ink-2">{e.disclaimer}</p>
      </Section>
    </article>
  );
}

function Item({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-ink-2">{k}</dt>
      <dd className={mono ? "hash break-all" : ""}>{v}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8 border-t border-rule pt-6">
      <h2 className="mb-3 font-serif text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Briefs({ items, kind }: { items: Brief[]; kind: "check" | "approval" | "error" }) {
  return (
    <ul className="ruled">
      {items.map((b) => {
        const r = String(b.attrs.result ?? b.attrs.decision ?? "error");
        const t = r === "pass" || r === "approved" ? "pass" : r === "flag" || r === "requested" ? "flag" : "block";
        return (
          <li key={b.seq} className="grid gap-x-4 py-2.5 sm:grid-cols-[3rem_minmax(0,1fr)_auto]">
            <span className="font-mono text-sm text-ink-2">#{b.seq}</span>
            <span className="min-w-0">
              <span className="font-medium">{kind === "approval" ? `${b.attrs.approver}: ${b.attrs.decision}` : b.name}</span>
              {b.output_preview && <span className="block text-ink-2">{b.output_preview}</span>}
            </span>
            <span><Tag tone={t}>{r}</Tag></span>
          </li>
        );
      })}
    </ul>
  );
}
