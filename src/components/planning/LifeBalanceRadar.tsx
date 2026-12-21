"use client";

import type { RoomBalanceMetric } from "@/lib/planning";

/**
 * Pure SVG 10-axis Life-Balance Radar visualizing balanced reading across
 * My Library's core life rooms.
 */
export function LifeBalanceRadar({
  metrics,
}: {
  metrics: RoomBalanceMetric[];
}) {
  const size = 340;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 110;
  const rings = [25, 50, 75, 100];
  const n = metrics.length || 1;

  function pointAt(index: number, pct: number): [number, number] {
    const angle = (Math.PI * 2 * index) / n - Math.PI / 2;
    const r = (pct / 100) * maxR;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  }

  const dataPolygon = metrics
    .map((m, i) => {
      const [x, y] = pointAt(i, Math.max(7, m.score));
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="w-full max-w-[330px] select-none overflow-visible"
        role="img"
        aria-label="Life-Balance Reading Radar across core rooms"
      >
        {rings.map((ring) => {
          const pts = metrics
            .map((_, i) =>
              pointAt(i, ring)
                .map((v) => v.toFixed(1))
                .join(","),
            )
            .join(" ");
          return (
            <polygon
              key={ring}
              points={pts}
              fill="none"
              stroke="currentColor"
              strokeOpacity={ring === 100 ? 0.2 : 0.09}
              strokeWidth={1}
              className="text-ink-500"
            />
          );
        })}

        {metrics.map((m, i) => {
          const [ex, ey] = pointAt(i, 100);
          const [lx, ly] = pointAt(i, 125);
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
                strokeOpacity={0.12}
                strokeWidth={1}
                className="text-ink-500"
              />
              <text
                x={lx}
                y={ly}
                textAnchor={anchor}
                dominantBaseline="middle"
                className={
                  "font-sans text-[10px] font-medium " +
                  (m.isAnchor
                    ? "fill-oxblood-600 font-bold"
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

        <polygon
          points={dataPolygon}
          className="fill-oxblood-600/18 stroke-oxblood-600"
          strokeWidth={2}
          strokeLinejoin="round"
        />

        {metrics.map((m, i) => {
          const [x, y] = pointAt(i, Math.max(7, m.score));
          return (
            <circle
              key={m.room}
              cx={x}
              cy={y}
              r={m.isAnchor ? 4.8 : 3.5}
              className={
                m.isNeglected
                  ? "fill-parchment-200 stroke-ink-400"
                  : m.isAnchor
                    ? "fill-amber-400 stroke-oxblood-600"
                    : "fill-oxblood-600 stroke-surface"
              }
              strokeWidth={1.6}
            >
              <title>
                {m.label}: {m.pagesRead} pages read · {m.libraryCount} book(s)
              </title>
            </circle>
          );
        })}
      </svg>
    </div>
  );
}
