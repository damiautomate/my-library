"use client";

import type { SpiritualPillarMetric } from "@/lib/spiritual-framework";
import type { SpiritualPillar } from "@/lib/taxonomy";

/**
 * Pure SVG 7-axis Spiritual Growth Radar for The Chapel's 7-Pillar Holistic
 * Christian Reading Framework. Every pillar axis & vertex is interactive.
 */
export function SpiritualBalanceRadar({
  metrics,
  selectedPillar,
  onSelectPillar,
}: {
  metrics: SpiritualPillarMetric[];
  selectedPillar: SpiritualPillar | null;
  onSelectPillar: (pillar: SpiritualPillar) => void;
}) {
  const width = 390;
  const height = 340;
  const cx = width / 2;
  const cy = height / 2 + 4;
  const maxR = 104;
  const rings = [25, 50, 75, 100];
  const n = metrics.length || 1;

  function pointAt(index: number, pct: number): [number, number] {
    const angle = (Math.PI * 2 * index) / n - Math.PI / 2;
    const r = (pct / 100) * maxR;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  }

  const dataPolygon = metrics
    .map((m, i) => {
      const [x, y] = pointAt(i, Math.max(8, m.score));
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full max-w-[360px] select-none overflow-visible"
        role="img"
        aria-label="7-Pillar Spiritual Reading Balance Radar"
      >
        {/* Concentric 7-sided rings */}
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
              strokeOpacity={ring === 100 ? 0.22 : 0.09}
              strokeWidth={1}
              className="text-ink-500"
            />
          );
        })}

        {/* Axes + Interactive Labels */}
        {metrics.map((m, i) => {
          const [ex, ey] = pointAt(i, 100);
          const [lx, ly] = pointAt(i, 128);
          const anchor =
            Math.abs(lx - cx) < 14 ? "middle" : lx > cx ? "start" : "end";
          const isSelected = selectedPillar === m.pillar;

          return (
            <g key={m.pillar}>
              <line
                x1={cx}
                y1={cy}
                x2={ex}
                y2={ey}
                stroke="currentColor"
                strokeOpacity={isSelected ? 0.45 : m.isActiveRotation ? 0.3 : 0.12}
                strokeWidth={isSelected ? 1.6 : 1}
                className={
                  isSelected
                    ? "text-oxblood-600"
                    : m.isActiveRotation
                      ? "text-amber-500"
                      : "text-ink-500"
                }
              />
              <g
                role="button"
                tabIndex={0}
                aria-label={`Pillar ${m.order}: ${m.label}. ${m.pagesRead} pages read across ${m.libraryCount} books.`}
                onClick={() => onSelectPillar(m.pillar)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectPillar(m.pillar);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                <text
                  x={lx}
                  y={ly - 4}
                  textAnchor={anchor}
                  dominantBaseline="middle"
                  className={
                    "font-sans text-[10px] transition-colors " +
                    (isSelected
                      ? "fill-oxblood-600 font-bold"
                      : m.isActiveRotation
                        ? "fill-amber-600 font-bold dark:fill-amber-400"
                        : m.isNeglected
                          ? "fill-ink-400 font-medium hover:fill-ink-700"
                          : "fill-ink-700 font-semibold hover:fill-ink-900")
                  }
                >
                  {m.order}. {m.shortLabel}
                </text>
                <text
                  x={lx}
                  y={ly + 8}
                  textAnchor={anchor}
                  dominantBaseline="middle"
                  className="fill-ink-400 font-mono text-[8.5px]"
                >
                  {m.pagesRead > 0 ? `${m.pagesRead}p · ` : ""}
                  {m.libraryCount} bk{m.libraryCount === 1 ? "" : "s"}
                </text>
                <title>
                  Pillar {m.order}: {m.label} — {m.pagesRead} pages read ·{" "}
                  {m.libraryCount} book(s)
                </title>
              </g>
            </g>
          );
        })}

        {/* Filled Spiritual Data Polygon */}
        <polygon
          points={dataPolygon}
          className="fill-amber-500/20 stroke-amber-500"
          strokeWidth={2.2}
          strokeLinejoin="round"
        />

        {/* Interactive Data Vertices */}
        {metrics.map((m, i) => {
          const [x, y] = pointAt(i, Math.max(8, m.score));
          const isSelected = selectedPillar === m.pillar;
          return (
            <g
              key={m.pillar}
              onClick={() => onSelectPillar(m.pillar)}
              className="cursor-pointer"
            >
              {(m.isActiveRotation || isSelected) && (
                <circle
                  cx={x}
                  cy={y}
                  r={9}
                  className={
                    isSelected
                      ? "fill-oxblood-600/20 stroke-oxblood-600/60"
                      : "fill-amber-400/22 stroke-amber-400/60"
                  }
                  strokeWidth={1.2}
                />
              )}
              <circle
                cx={x}
                cy={y}
                r={isSelected ? 5.2 : m.isActiveRotation ? 4.8 : 3.7}
                className={
                  isSelected
                    ? "fill-oxblood-600 stroke-surface"
                    : m.isNeglected
                      ? "fill-parchment-200 stroke-ink-400"
                      : m.isActiveRotation
                        ? "fill-amber-400 stroke-amber-700"
                        : "fill-amber-500 stroke-surface"
                }
                strokeWidth={1.6}
              >
                <title>
                  Pillar {m.order}: {m.label} — {m.pagesRead} pages ·{" "}
                  {m.libraryCount} book(s) (click to inspect)
                </title>
              </circle>
            </g>
          );
        })}
      </svg>

      <p className="mt-0.5 text-[11px] text-ink-400">
        Click any pillar on the chart to inspect sub-shelves &amp; books
      </p>
    </div>
  );
}
