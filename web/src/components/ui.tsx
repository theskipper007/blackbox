import type { ReactNode } from "react";
import type { Tone } from "../lib/model";

const TONE_CLS: Record<Tone, string> = {
  neutral: "bg-well text-ink-2",
  pass: "bg-pass-wash text-pass",
  flag: "bg-flag-wash text-flag",
  block: "bg-block-wash text-block",
  signal: "bg-signal-wash text-signal-ink",
};

export function Tag({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-0.5 text-[0.8125rem] font-medium ${TONE_CLS[tone]}`}>{children}</span>;
}

export function ToneIcon({ tone, size = 14 }: { tone: Tone; size?: number }) {
  const s = size;
  if (tone === "pass")
    return (
      <svg width={s} height={s} viewBox="0 0 14 14" aria-hidden>
        <circle cx="7" cy="7" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M4.2 7.2 6.1 9l3.7-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  if (tone === "flag")
    return (
      <svg width={s} height={s} viewBox="0 0 14 14" aria-hidden>
        <path d="M7 1.2 13 12.3H1Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M7 5.3v3.2M7 10.3v.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  if (tone === "block")
    return (
      <svg width={s} height={s} viewBox="0 0 14 14" aria-hidden>
        <circle cx="7" cy="7" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M4.5 4.5l5 5M9.5 4.5l-5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  return (
    <svg width={s} height={s} viewBox="0 0 14 14" aria-hidden>
      <circle cx="7" cy="7" r="3" fill="currentColor" />
    </svg>
  );
}

export function Sheet({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-lg border border-rule bg-sheet ${className}`}>{children}</section>;
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="font-mono text-[0.8125rem] font-medium tracking-wide text-signal-ink uppercase">{children}</p>;
}

export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-ink-2">{label}</dt>
      <dd className="mt-1 font-serif text-2xl leading-tight font-semibold">{value}</dd>
      {note && <dd className="mt-1 text-sm text-ink-2">{note}</dd>}
    </div>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-3 p-8 text-ink-2">
      <span className="h-2 w-2 animate-pulse rounded-full bg-signal" aria-hidden />
      {label}
    </div>
  );
}

export function ErrorNote({ error }: { error: string }) {
  return (
    <div role="alert" className="m-4 rounded-md border border-block/40 bg-block-wash p-4 text-ink">
      <p className="font-medium">That didn't load.</p>
      <p className="mt-1 text-ink-2">{error}</p>
    </div>
  );
}

export function Code({ children, label }: { children: string; label?: string }) {
  return (
    <figure className="min-w-0">
      {label && <figcaption className="mb-2 font-mono text-[0.8125rem] text-ink-2">{label}</figcaption>}
      <pre className="overflow-x-auto rounded-md bg-[#1d1b17] p-4 font-mono text-[0.8125rem] leading-relaxed whitespace-pre-wrap text-[#ece8df] [overflow-wrap:anywhere]">
        <code>{children}</code>
      </pre>
    </figure>
  );
}
