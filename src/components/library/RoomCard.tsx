"use client";

import Link from "next/link";
import {
  Anchor,
  ArrowUpRight,
  Baby,
  Coins,
  Compass,
  Cross,
  Crown,
  Hammer,
  Heart,
  LucideIcon,
  ScrollText,
  Telescope,
  Trees,
} from "lucide-react";
import { ROOMS, type Room } from "@/lib/taxonomy";

const ICONS: Record<string, LucideIcon> = {
  Compass,
  Anchor,
  Hammer,
  Coins,
  Cross,
  Heart,
  Crown,
  Telescope,
  Trees,
  ScrollText,
  Baby,
};

const ROOM_STYLE: Record<
  Room,
  { badgeBg: string; iconColor: string; friendly: string }
> = {
  hall_of_awakening: {
    badgeBg: "bg-indigo-500/12",
    iconColor: "text-indigo-600",
    friendly: "Purpose & Calling",
  },
  foundation_room: {
    badgeBg: "bg-emerald-500/12",
    iconColor: "text-emerald-600",
    friendly: "Habits, Mind & Health",
  },
  workshop: {
    badgeBg: "bg-blue-500/12",
    iconColor: "text-blue-600",
    friendly: "Skills, Craft & Career",
  },
  counting_room: {
    badgeBg: "bg-amber-500/14",
    iconColor: "text-amber-600",
    friendly: "Money, Business & Investing",
  },
  chapel: {
    badgeBg: "bg-violet-500/12",
    iconColor: "text-violet-600",
    friendly: "Faith, Prayer & Spiritual Growth",
  },
  drawing_room: {
    badgeBg: "bg-rose-500/12",
    iconColor: "text-rose-600",
    friendly: "Marriage, Family & People",
  },
  war_room: {
    badgeBg: "bg-slate-500/14",
    iconColor: "text-slate-700",
    friendly: "Leadership & Power",
  },
  observatory: {
    badgeBg: "bg-cyan-500/12",
    iconColor: "text-cyan-600",
    friendly: "Strategy, Science & Future",
  },
  garden: {
    badgeBg: "bg-teal-500/12",
    iconColor: "text-teal-600",
    friendly: "Rest, Stories & Creativity",
  },
  hall_of_elders: {
    badgeBg: "bg-orange-500/12",
    iconColor: "text-orange-600",
    friendly: "Biographies & Wisdom",
  },
  childrens_wing: {
    badgeBg: "bg-sky-500/12",
    iconColor: "text-sky-600",
    friendly: "Young Readers",
  },
};

interface RoomCardProps {
  roomKey: Room;
  count: number;
  size?: "1x1" | "2x1" | "1x2";
}

export function RoomCard({ roomKey, count, size = "1x1" }: RoomCardProps) {
  const room = ROOMS[roomKey];
  const Icon = ICONS[room.icon] ?? Compass;
  const style = ROOM_STYLE[roomKey];

  const sizeClass =
    size === "2x1"
      ? "md:col-span-2"
      : size === "1x2"
        ? "md:row-span-2"
        : "";

  return (
    <Link
      href={`/library/room/${roomKey}`}
      className={
        `group ml-card relative flex flex-col justify-between p-5 transition-all duration-150 hover:-translate-y-0.5 hover:border-oxblood-600/30 hover:shadow-paper-lg ` +
        sizeClass
      }
    >
      <div className="flex items-center justify-between">
        <div
          className={`flex h-10 w-10 items-center justify-center rounded-xl ${style.badgeBg} ${style.iconColor}`}
        >
          <Icon size={19} />
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-parchment-100 px-2.5 py-0.5 text-xs font-medium text-ink-600">
          {count} {count === 1 ? "book" : "books"}
          <ArrowUpRight
            size={12}
            className="text-ink-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-oxblood-600"
          />
        </span>
      </div>

      <div className="mt-5">
        <p className="text-[11px] font-semibold text-ink-500">{style.friendly}</p>
        <h3 className="mt-0.5 font-sans text-base font-bold tracking-tight text-ink-900 group-hover:text-oxblood-700 transition-colors">
          {room.label}
        </h3>
        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-500">
          {room.desc}
        </p>
      </div>
    </Link>
  );
}
