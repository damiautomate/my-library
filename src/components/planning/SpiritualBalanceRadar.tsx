"use client";

import type { SpiritualPillarMetric } from "@/lib/spiritual-framework";
import type { SpiritualPillar } from "@/lib/taxonomy";

function radarSubLabel(
  m: SpiritualPillarMetric,
  livedScore?: number,
  prevLivedScore?: number,
): string {
  if (typeof livedScore === "number") {
    const delta =
      typeof prevLivedScore === "number" ? livedScore - prevLivedScore : 0;
    const deltaTxt =
      delta >= 4 ? ` (+${delta}↑)` : delta <= -4 ? ` (${delta}↓)` : "";
    const readCount = m.completedCount + m.reflectCount;
    return `${livedScore}% str${deltaTxt} · ${readCount} read`;
  }

  const parts: string[] = [];
  const finishedLike = m.completedCount + m.reflectCount;
  if (finishedLike > 0) parts.push(`${finishedLike} read`);
  if (m.readingCount + m.pausedCount > 0) {
    parts.push(`${m.readingCount + m.pausedCount} active`);
  }
  if (parts.length === 0) {
    if (m.libraryCount > 0) return `0 read · ${m.libraryCount} site`;
    if (m.pcOnlyCount > 0) return `0 site · ${m.pcOnlyCount} PC`;
    return "0 books";
  }
  return parts.join(" · ");
}

/**
 * Pure SVG Dual-Layer 7-axis Spiritual Growth Radar:
 * - Layer 1 (Amber): Books Read (Completed -> 95% Reflect -> Reading %)
 * - Layer 2 (Emerald/Cyan overlay, when checkup taken): Lived Strength (0..100%)
 */
export function SpiritualBalanceRadar({
  metrics,
  selectedPillar,
  onSelectPillar,
  livedScores,
  prevLivedScores,
}: {
  metrics: SpiritualPillarMetric[];
  selectedPillar: SpiritualPillar | null;
  onSelectPillar: (pillar: SpiritualPillar) => void;
  livedScores?: Partial<Record<SpiritualPillar, number>>;
  prevLivedScores?: Partial<Record<SpiritualPillar, number>>;
}) {
  const width = 394;
  const height = 334;
  const cx = width / 2;
  const cy = height / 2 + 4;
  const maxR = 102;
  const rings = [25, 50, 75, 100];
  const n = metrics.length || 1;
  const hasLived = Boolean(
    livedScores && Object.keys(livedScores).length > 0,
  );

  function pointAt(index: number, pct: number): [number, number] {
    const angle = (Math.PI * 2 * index) / n - Math.PI / 2;
    const r = (pct / 100) * maxR;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  }

  const readingPolygon = metrics
    .map((m, i) => {
      const [x, y] = pointAt(i, Math.max(7, m.score));
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const livedPolygon = hasLived
    ? metrics
        .map((m, i) => {
          const val = livedScores?.[m.pillar] ?? 60;
          const [x, y] = pointAt(i, Math.max(10, val));
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(" ")
    : "";

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full max-w-[358px] select-none overflow-visible"
        role="img"
        aria-label="7-Pillar Spiritual Reading & Lived Strength Radar"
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
              strokeOpacity={ring === 100 ? 0.22 : 0.09}
              strokeWidth={1}
              className="text-ink-500"
            />
          );
        })}

        {metrics.map((m, i) => {
          const [ex, ey] = pointAt(i, 100);
          const [lx, ly] = pointAt(i, 127);
          const anchor =
            Math.abs(lx - cx) < 14 ? "middle" : lx > cx ? "start" : "end";
          const isSelected = selectedPillar === m.pillar;
          const lived = livedScores?.[m.pillar];
          const prevLived = prevLivedScores?.[m.pillar];
          const needsLight = typeof lived === "number" && lived < 52;

          return (
            <g key={m.pillar}>
              <line
                x1={cx}
                y1={cy}
                x2={ex}
                y2={ey}
                stroke="currentColor"
                strokeOpacity={
                  isSelected ? 0.45 : needsLight ? 0.35 : 0.12
                }
                strokeWidth={isSelected || needsLight ? 1.5 : 1}
                className={
                  isSelected
                    ? "text-oxblood-600"
                    : needsLight
                      ? "text-rose-500"
                      : "text-ink-500"
                }
              />
              <g
                role="button"
                tabIndex={0}
                aria-label={`Pillar ${m.order}: ${m.shortLabel}`}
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
                      : needsLight
                        ? "fill-rose-500 font-bold dark:fill-rose-400"
                        : m.isActiveRotation
                          ? "fill-amber-600 font-bold dark:fill-amber-400"
                          : m.isNeglected
                            ? "fill-ink-400 font-medium hover:fill-ink-700"
                            : "fill-ink-800 font-semibold hover:fill-ink-900")
                  }
                >
                  {m.order}. {m.shortLabel}
                  {needsLight ? " !" : ""}
                </text>
                <text
                  x={lx}
                  y={ly + 8}
                  textAnchor={anchor}
                  dominantBaseline="middle"
                  className={
                    "font-mono text-[8.5px] " +
                    (needsLight
                      ? "fill-rose-500/90 font-semibold dark:fill-rose-400"
                      : "fill-ink-400")
                  }
                >
                  {radarSubLabel(m, lived, prevLived)}
                </text>
                <title>
                  P{m.order} {m.shortLabel}
                  {typeof lived === "number"
                    ? ` · Lived strength: ${lived}%`
                    : ""}
                  {" · "}
                  {m.completedCount} completed · {m.reflectCount} reflect ·{" "}
                  {m.readingCount} reading
                </title>
              </g>
            </g>
          );
        })}

        {/* Layer 1: Books Read Polygon (Amber) */}
        <polygon
          points={readingPolygon}
          className="fill-amber-500/18 stroke-amber-500"
          strokeWidth={2}
          strokeLinejoin="round"
        />

        {/* Layer 2: Lived Strength Polygon (Emerald Dashed Overlay) */}
        {hasLived && (
          <polygon
            points={livedPolygon}
            className="fill-emerald-500/12 stroke-emerald-500"
            strokeWidth={2}
            strokeDasharray="4 2.5"
            strokeLinejoin="round"
          />
        )}

        {/* Reading Vertices */}
        {metrics.map((m, i) => {
          const [x, y] = pointAt(i, Math.max(7, m.score));
          const isSelected = selectedPillar === m.pillar;
          return (
            <circle
              key={`read-${m.pillar}`}
              cx={x}
              cy={y}
              r={isSelected ? 4.8 : 3.4}
              onClick={() => onSelectPillar(m.pillar)}
              className={
                "cursor-pointer " +
                (isSelected
                  ? "fill-oxblood-600 stroke-surface"
                  : m.isNeglected
                    ? "fill-parchment-200 stroke-ink-400"
                    : "fill-amber-400 stroke-amber-700")
              }
              strokeWidth={1.5}
            />
          );
        })}

        {/* Lived Strength Vertices */}
        {hasLived &&
          metrics.map((m, i) => {
            const val = livedScores?.[m.pillar];
            if (typeof val !== "number") return null;
            const [x, y] = pointAt(i, Math.max(10, val));
            const weak = val < 52;
            return (
              <circle
                key={`lived-${m.pillar}`}
                cx={x}
                cy={y}
                r={weak ? 4.6 : 3.6}
                onClick={() => onSelectPillar(m.pillar)}
                className={
                  "cursor-pointer " +
                  (weak
                    ? "fill-rose-500 stroke-surface"
                    : "fill-emerald-500 stroke-surface")
                }
                strokeWidth={1.6}
              >
                <title>
                  P{m.order} {m.shortLabel} — Lived Strength: {val}%
                  {weak ? " (Needs Light)" : ""}
                </title>
              </circle>
            );
          })}
      </svg>

      {hasLived && (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-4 text-[10.5px] text-ink-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 bg-amber-500" />
            Books Read
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 border-t-2 border-dashed border-emerald-500" />
            Lived Strength
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            Needs Light (&lt;52%)
          </span>
        </div>
      )}
    </div>
  );
}
