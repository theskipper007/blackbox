import { useEffect, useMemo, useRef } from "react";
import { LANES, laneOf, title, tone, TYPE_LABEL, TONE_WORD, type Tone } from "../lib/model";
import type { LedgerEvent } from "../lib/types";

const LANE_W = 168;
const NODE_W = 152;
const NODE_H = 44;
const ROW = 56;
const TOP = 52;
const W = LANE_W * LANES.length;

const STROKE: Record<Tone, string> = {
  neutral: "var(--rule-strong)", pass: "var(--pass)", flag: "var(--flag)", block: "var(--block)", signal: "var(--signal)",
};
const FILL: Record<Tone, string> = {
  neutral: "var(--sheet)", pass: "var(--pass-wash)", flag: "var(--flag-wash)", block: "var(--block-wash)", signal: "var(--signal-wash)",
};

type Props = {
  events: LedgerEvent[];
  selected: number | null;
  onSelect: (seq: number) => void;
  active?: number | null;
  highlight?: Set<number> | null;
  broken?: Set<number>;
  follow?: boolean;
  compact?: boolean;
  fit?: boolean;
};

/** The run drawn as a flight path: one column per kind of actor, one row per step, lines from cause to effect. */
export function Graph({ events, selected, onSelect, active = null, highlight = null, broken, follow = false, compact = false, fit = false }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const pos = useMemo(() => {
    const m = new Map<number, { x: number; y: number }>();
    events.forEach((e, i) => {
      const lane = LANES.findIndex((l) => l.id === laneOf(e));
      m.set(e.seq, { x: lane * LANE_W + (LANE_W - NODE_W) / 2, y: TOP + i * ROW });
    });
    return m;
  }, [events]);
  const H = TOP + Math.max(events.length, 1) * ROW + 8;

  useEffect(() => {
    if (!follow || !scroller.current || active == null) return;
    const p = pos.get(active);
    if (!p) return;
    const el = scroller.current;
    const target = p.y - el.clientHeight + NODE_H + 80;
    if (target > el.scrollTop) el.scrollTo({ top: target, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [active, follow, pos]);

  // Elbow routing: leave the cause from its side along its own row (no other step shares a row),
  // run down the gutter of the effect's column, and enter the effect from the side. Lines never cross a box.
  const edge = (from: number, to: number, dashed: boolean, key: string) => {
    const a = pos.get(from);
    const b = pos.get(to);
    if (!a || !b) return null;
    const laneA = Math.floor(a.x / LANE_W), laneB = Math.floor(b.x / LANE_W);
    const goLeft = laneB < laneA;
    const ay = a.y + NODE_H / 2, by = b.y + NODE_H / 2 + (dashed ? 6 : 0);
    const ax = goLeft || laneB === laneA ? a.x : a.x + NODE_W;
    const gutter = goLeft ? laneB * LANE_W + LANE_W - 4 : laneB * LANE_W + 4;
    const bx = goLeft ? b.x + NODE_W : b.x;
    const r = 6;
    const down = by > ay;
    const dirH = gutter < ax ? -1 : 1;
    const d = down
      ? `M${ax} ${ay} H${gutter - dirH * r} Q${gutter} ${ay} ${gutter} ${ay + r} V${by - r} Q${gutter} ${by} ${gutter + (bx > gutter ? r : -r)} ${by} H${bx + (bx > gutter ? -2 : 2)}`
      : `M${ax} ${ay} H${bx}`;
    const dim = highlight && !(highlight.has(from) && highlight.has(to));
    return (
      <path
        key={key}
        d={d}
        fill="none"
        stroke={dashed ? "var(--slate)" : "var(--ink-3)"}
        strokeWidth={dashed ? 1 : 1.25}
        strokeDasharray={dashed ? "3 4" : undefined}
        opacity={dim ? 0.12 : dashed ? 0.6 : 0.75}
        markerEnd="url(#bb-arrow)"
      />
    );
  };

  return (
    <div ref={scroller} className={`relative overflow-auto ${compact ? "" : "max-h-[min(72dvh,760px)]"}`}>
      <svg viewBox={`0 0 ${W} ${H}`} width={fit ? "100%" : W} height={fit ? undefined : H} className={fit ? "block h-auto w-full" : "block min-w-[1008px]"} role="img" aria-label={`Graph of ${events.length} recorded steps`}>
        <defs>
          <marker id="bb-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" fill="var(--ink-3)" />
          </marker>
        </defs>
        {LANES.map((l, i) => (
          <g key={l.id}>
            {i > 0 && <line x1={i * LANE_W} x2={i * LANE_W} y1={8} y2={H} stroke="var(--rule)" />}
            <text x={i * LANE_W + LANE_W / 2} y={22} textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--ink)">{l.label}</text>
            <text x={i * LANE_W + LANE_W / 2} y={38} textAnchor="middle" fontSize="11.5" fill="var(--ink-2)">{l.hint}</text>
          </g>
        ))}
        <g>
          {events.map((e) => (e.parent != null ? edge(e.parent, e.seq, false, `p${e.seq}`) : null))}
          {(highlight || selected != null) &&
            events.flatMap((e) =>
              e.uses
                .filter((u) => u !== e.parent && (highlight ? highlight.has(e.seq) : e.seq === selected))
                .map((u) => edge(u, e.seq, true, `u${e.seq}-${u}`)),
            )}
        </g>
        {events.map((e) => {
          const p = pos.get(e.seq)!;
          const t = tone(e);
          const isSel = selected === e.seq;
          const isActive = active === e.seq;
          const isBroken = broken?.has(e.seq);
          const dim = highlight && !highlight.has(e.seq);
          const word = TONE_WORD[t];
          return (
            <g
              key={e.seq}
              className="node-in cursor-pointer"
              opacity={dim ? 0.28 : 1}
              onClick={() => onSelect(e.seq)}
              onKeyDown={(k) => (k.key === "Enter" || k.key === " ") && (k.preventDefault(), onSelect(e.seq))}
              tabIndex={0}
              role="button"
              aria-pressed={isSel}
              aria-label={`Step ${e.seq}: ${title(e)}${word ? `, ${word}` : ""}`}
            >
              <rect
                x={p.x}
                y={p.y}
                width={NODE_W}
                height={NODE_H}
                rx={6}
                fill={isBroken ? "var(--block-wash)" : FILL[t]}
                stroke={isBroken ? "var(--block)" : isActive ? "var(--signal)" : isSel ? "var(--ink)" : STROKE[t]}
                strokeWidth={isActive || isSel || isBroken ? 2 : 1.25}
                strokeDasharray={isBroken ? "4 3" : undefined}
              />
              <text x={p.x + 10} y={p.y + 18} fontSize="13" fontWeight="600" fill="var(--ink)">{clip(title(e), 19)}</text>
              <text x={p.x + 10} y={p.y + 34} fontSize="11.5" fill="var(--ink-2)">
                {isBroken ? "chain broken" : clip(`${e.seq} · ${word || TYPE_LABEL[e.type]}`, 22)}
              </text>
              {isActive && (
                <>
                  <circle cx={p.x + NODE_W - 12} cy={p.y + 12} r={4} fill="var(--signal)" />
                  <circle cx={p.x + NODE_W - 12} cy={p.y + 12} r={6} fill="none" stroke="var(--signal)" className="pulse" />
                </>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
