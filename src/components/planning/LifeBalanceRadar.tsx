"use client";

import type { RoomBalanceMetric } from "@/lib/planning";
import type { Room } from "@/lib/taxonomy";

/**
 * Pure SVG Dual-Layer 10-axis Life-Balance Radar:
 * - Layer 1 (Accent Blue): Books Read across 10 core life rooms
 * - Layer 2 (Emerald Dashed, optional): Lived Strength from 10-Area Growth Pulse
 */
export function LifeBalanceRadar({
  metrics,
  onRoomClick,
  expandableRooms = ["chapel"],
  livedRoomScores,
}: {
  metrics: RoomBalanceMetric[];
  onRoomClick?: (room: Room) => void;
  expandableRooms?: Room[];
  livedRoomScores?: Partial<Record<Room, number>>;
}) {
  const size = 340;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 108;
  const rings = [25, 50, 75, 100];
  const n = metrics.length || 1;
  const expandableSet = new Set<Room>(expandableRooms);
  const hasLived = Boolean(
    livedRoomScores && Object.keys(livedRoomScores).length > 0,
  );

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

  const livedPolygon = hasLived
    ? metrics
        .map((m, i) => {
          const val = livedRoomScores?.[m.room] ?? 60;
          const [x, y] = pointAt(i, Math.max(10, val));
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(" ")
    : "";

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="w-full max-w-[330px] select-none overflow-visible"
        role="img"
        aria-label="Life-Balance Reading & Lived Strength Radar"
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
          const canDrill = Boolean(onRoomClick && expandableSet.has(m.room));
          const lived = livedRoomScores?.[m.room];
          const needsLight = typeof lived === "number" && lived < 52;

          return (
            <g key={m.room}>
              <line
                x1={cx}
                y1={cy}
                x2={ex}
                y2={ey}
                stroke="currentColor"
                strokeOpacity={canDrill || needsLight ? 0.28 : 0.12}
                strokeWidth={canDrill || needsLight ? 1.25 : 1}
                className={
                  needsLight
                    ? "text-rose-500"
                    : canDrill
                      ? "text-amber-500"
                      : "text-ink-500"
                }
              />
              {canDrill ? (
                <g
                  role="button"
                  tabIndex={0}
                  aria-label={`Inspect ${m.shortLabel} subcategories`}
                  onClick={() => onRoomClick?.(m.room)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onRoomClick?.(m.room);
                    }
                  }}
                  className="group cursor-pointer focus:outline-none"
                >
                  <rect
                    x={
                      anchor === "middle"
                        ? lx - 42
                        : anchor === "start"
                          ? lx - 6
                          : lx - 78
                    }
                    y={ly - 11}
                    width={84}
                    height={22}
                    rx={11}
                    className="fill-amber-500/12 stroke-amber-500/35 transition-colors group-hover:fill-amber-500/22 group-hover:stroke-amber-500/70"
                    strokeWidth={1}
                  />
                  <text
                    x={lx}
                    y={ly + 0.5}
                    textAnchor={anchor}
                    dominantBaseline="middle"
                    className="fill-amber-600 font-sans text-[10px] font-bold transition-colors group-hover:fill-amber-500 dark:fill-amber-400"
                  >
                    {m.shortLabel} ▸
                  </text>
                </g>
              ) : (
                <text
                  x={lx}
                  y={ly}
                  textAnchor={anchor}
                  dominantBaseline="middle"
                  className={
                    "font-sans text-[10px] font-medium " +
                    (needsLight
                      ? "fill-rose-500 font-bold dark:fill-rose-400"
                      : m.isAnchor
                        ? "fill-oxblood-600 font-bold"
                        : m.isNeglected
                          ? "fill-ink-400"
                          : "fill-ink-700")
                  }
                >
                  {m.shortLabel}
                  {typeof lived === "number" ? ` ${lived}%` : ""}
                </text>
              )}
            </g>
          );
        })}

        <polygon
          points={dataPolygon}
          className="fill-oxblood-600/18 stroke-oxblood-600"
          strokeWidth={2}
          strokeLinejoin="round"
        />

        {hasLived && (
          <polygon
            points={livedPolygon}
            className="fill-emerald-500/12 stroke-emerald-500"
            strokeWidth={2}
            strokeDasharray="4 2.5"
            strokeLinejoin="round"
          />
        )}

        {metrics.map((m, i) => {
          const [x, y] = pointAt(i, Math.max(7, m.score));
          const canDrill = Boolean(onRoomClick && expandableSet.has(m.room));
          return (
            <circle
              key={`read-${m.room}`}
              cx={x}
              cy={y}
              r={m.isAnchor || canDrill ? 4.6 : 3.4}
              onClick={canDrill ? () => onRoomClick?.(m.room) : undefined}
              className={
                (canDrill ? "cursor-pointer " : "") +
                (m.isNeglected
                  ? "fill-parchment-200 stroke-ink-400"
                  : m.isAnchor || canDrill
                    ? "fill-amber-400 stroke-oxblood-600"
                    : "fill-oxblood-600 stroke-surface")
              }
              strokeWidth={1.6}
            >
              <title>
                {m.label}: {m.completedCount} completed · {m.reflectCount}{" "}
                reflect · {m.readingCount} reading
              </title>
            </circle>
          );
        })}

        {hasLived &&
          metrics.map((m, i) => {
            const val = livedRoomScores?.[m.room];
            if (typeof val !== "number") return null;
            const [x, y] = pointAt(i, Math.max(10, val));
            const weak = val < 52;
            return (
              <circle
                key={`lived-${m.room}`}
                cx={x}
                cy={y}
                r={weak ? 4.4 : 3.5}
                className={
                  weak
                    ? "fill-rose-500 stroke-surface"
                    : "fill-emerald-500 stroke-surface"
                }
                strokeWidth={1.5}
              >
                <title>
                  {m.label} — Lived Strength: {val}%
                </title>
              </circle>
            );
          })}
      </svg>

      {hasLived ? (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-4 text-[10.5px] text-ink-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 bg-oxblood-600" />
            Books Read
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 border-t-2 border-dashed border-emerald-500" />
            Lived Strength
          </span>
        </div>
      ) : (
        onRoomClick &&
        expandableRooms.includes("chapel") && (
          <button
            type="button"
            onClick={() => onRoomClick("chapel")}
            className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-3 py-1 text-[11px] font-medium text-amber-700 transition-colors hover:bg-amber-500/20 dark:text-amber-300"
          >
            Click <span className="font-bold">Spiritual</span> to inspect its 7
            Pillars →
          </button>
        )
      )}
    </div>
  );
}
