import { useMemo } from "react";
import { LANES, laneOf, title, tone, type Tone } from "../lib/model";
import { ms } from "../lib/format";
import type { LedgerEvent } from "../lib/types";

const LABEL_W = 150;
const W = 1008;
const LANE_H = 44;
const GAP_CAP = 1200; // ms of quiet time shown before a gap is cut and labelled
const COLOR: Record<Tone, string> = {
  neutral: "var(--slate)", pass: "var(--pass)", flag: "var(--flag)", block: "var(--block)", signal: "var(--signal)",
};

/** Swimlanes on one time axis. Long waits (a person deciding) are cut and labelled so the fast steps stay readable. */
export function Timeline({ events, selected, onSelect }: { events: LedgerEvent[]; selected: number | null; onSelect: (s: number) => void }) {
  const layout = useMemo(() => {
    const ends = events.map((e) => Date.parse(e.ts));
    const spans = events.map((e, i) => ({ e, end: ends[i], start: ends[i] - Number(e.attrs.latency_ms ?? 0) }));
    let cursor = 0;
    let prevEnd = spans[0]?.start ?? 0;
    const cuts: { x: number; wait: number }[] = [];
    const placed = spans.map((s) => {
      const gap = Math.max(s.start - prevEnd, 0);
      if (gap > GAP_CAP) {
        cuts.push({ x: cursor + GAP_CAP / 2, wait: gap });
        cursor += GAP_CAP;
      } else cursor += gap;
      const x0 = cursor;
      cursor += Math.min(s.end - s.start, 6000);
      prevEnd = Math.max(prevEnd, s.end);
      return { ...s, x0, x1: cursor };
    });
    const total = Math.max(cursor, 1);
    const k = (W - LABEL_W - 24) / total;
    return { placed, cuts, k };
  }, [events]);
  const H = 28 + LANES.length * LANE_H + 24;
  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block min-w-[1008px]" role="img" aria-label="Timeline of the run by lane">
        {LANES.map((l, i) => (
          <g key={l.id}>
            <line x1={0} x2={W} y1={28 + i * LANE_H} y2={28 + i * LANE_H} stroke="var(--rule)" />
            <text x={8} y={28 + i * LANE_H + 26} fontSize="13" fontWeight="600" fill="var(--ink)">{l.label}</text>
          </g>
        ))}
        <line x1={0} x2={W} y1={28 + LANES.length * LANE_H} y2={28 + LANES.length * LANE_H} stroke="var(--rule)" />
        {layout.cuts.map((c, i) => {
          const x = LABEL_W + c.x * layout.k;
          return (
            <g key={i}>
              <line x1={x} x2={x} y1={28} y2={28 + LANES.length * LANE_H} stroke="var(--rule-strong)" strokeDasharray="2 4" />
              <text x={x} y={18} textAnchor="middle" fontSize="11.5" fill="var(--ink-2)">waited {ms(c.wait)}</text>
            </g>
          );
        })}
        {layout.placed.map(({ e, x0, x1 }) => {
          const lane = LANES.findIndex((l) => l.id === laneOf(e));
          const x = LABEL_W + x0 * layout.k;
          const w = Math.max((x1 - x0) * layout.k, 5);
          const y = 28 + lane * LANE_H + 12;
          const t = tone(e);
          return (
            <rect
              key={e.seq}
              x={x}
              y={y}
              width={w}
              height={20}
              rx={3}
              fill={COLOR[t]}
              opacity={selected === e.seq ? 1 : 0.72}
              stroke={selected === e.seq ? "var(--ink)" : "none"}
              strokeWidth={2}
              className="cursor-pointer"
              onClick={() => onSelect(e.seq)}
            >
              <title>{`${e.seq}. ${title(e)} (${ms(Number(e.attrs.latency_ms ?? 0))})`}</title>
            </rect>
          );
        })}
        <text x={LABEL_W} y={H - 6} fontSize="11.5" fill="var(--ink-2)">start</text>
        <text x={W - 8} y={H - 6} textAnchor="end" fontSize="11.5" fill="var(--ink-2)">end · bar length is time taken, long waits cut</text>
      </svg>
    </div>
  );
}
