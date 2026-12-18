"use client";

import type { RoomBalanceMetric } from "@/lib/planning";

/**
 * Pure SVG 10-axis Life-Balance Radar visualizing balanced reading across
 * My Library's core life rooms. Zero charting dependencies, dark-mode aware.
 */
export function LifeBalanceRadar({
  metrics,
}: {
  metrics: RoomBalanceMetric[];
}) {
  const size = 340;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 112;
  const rings = [25, 50, 75, 100];
  const n = metrics.length || 1;

  function pointAt(index: number, pct: number): [number, number] {
    const angle = (Math.PI * 2 * index) / n - Math.PI / 2;
    const r = (pct / 100) * maxR;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  }

  const dataPolygon = metrics
    .map((m, i) => {
      // Give zero-score rooms a tiny 6% hub radius so the polygon reads cleanly
      const [x, y] = pointAt(i, Math.max(6, m.score));
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="w-full max-w-[340px] select-none overflow-visible"
        role="img"
        aria-label="Life-Balance Reading Radar across core rooms"
      >
        {/* Concentric grid rings */}
        {rings.map((ring) => {
          const pts = metrics
            .map((_, i) => pointAt(i, ring).map((v) => v.toFixed(1)).join(","))
            .join(" ");
          return (
            <polygon
              key={ring}
              points={pts}
              fill="none"
              stroke="currentColor"
              strokeOpacity={ring === 100 ? 0.22 : 0.1}
              strokeWidth={1}
              className="text-ink-500"
            />
          );
        })}

        {/* Axis spokes & labels */}
        {metrics.map((m, i) => {
          const [ex, ey] = pointAt(i, 100);
          const [lx, ly] = pointAt(i, 124);
          const anchor =
            Math.abs(lx - cx) < 12 ? "middle" : lx > cx ? "start" : "end";
          return (
            <g key={m.room}>
              <line
                x1={cx}
                y1={cy}
                x2={ex}
                y2={ey}
                stroke="currentColor"
                strokeOpacity={0.14}
                strokeWidth={1}
                className="text-ink-500"
              />
              <text
                x={lx}
                y={ly}
                textAnchor={anchor}
                dominantBaseline="middle"
                className={
                  "text-[9.5px] font-mono uppercase tracking-[0.06em] " +
                  (m.isAnchor
                    ? "fill-oxblood-700 font-semibold"
                    : m.isNeglected
                      ? "fill-ink-400"
                      : "fill-ink-700")
                }
              >
                {m.shortLabel}
              </text>
            </g>
          );
        })}

        {/* Coverage polygon */}
        <polygon
          points={dataPolygon}
          className="fill-oxblood-600/25 stroke-oxblood-700"
          strokeWidth={2}
          strokeLinejoin="round"
        />

        {/* Vertex dots */}
        {metrics.map((m, i) => {
          const [x, y] = pointAt(i, Math.max(6, m.score));
          return (
            <circle
              key={m.room}
              cx={x}
              cy={y}
              r={m.isAnchor ? 4.5 : 3.2}
              className={
                m.isNeglected
                  ? "fill-parchment-200 stroke-ink-400"
                  : m.isAnchor
                    ? "fill-gold-500 stroke-oxblood-700"
                    : "fill-oxblood-700 stroke-parchment-50"
              }
              strokeWidth={1.4}
            >
              <title>
                {m.label}: {m.pagesRead} pages read · {m.libraryCount} book(s) in library
              </title>
            </circle>
          );
        })}
      </svg>
    </div>
  );
}
