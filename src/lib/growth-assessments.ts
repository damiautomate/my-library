"use client";

import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "./firebase/client";
import type {
  AssessmentHistoryEntry,
  GrowthAssessmentDoc,
  GrowthTargetItem,
  LifeAreaPulseState,
  SpiritualCheckupState,
} from "./types";

const COL = "growth_assessments";

function localKey(userId: string): string {
  return `ml.growthAssessment.v1.${userId}`;
}

export function getCachedGrowthAssessment(
  userId: string,
): GrowthAssessmentDoc | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(localKey(userId));
    return raw ? (JSON.parse(raw) as GrowthAssessmentDoc) : null;
  } catch {
    return null;
  }
}

function writeCachedGrowthAssessment(
  userId: string,
  data: GrowthAssessmentDoc,
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(localKey(userId), JSON.stringify(data));
  } catch {}
}

function stripUndefinedDeep<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((v) => stripUndefinedDeep(v)) as unknown as T;
  }
  if (val && typeof val === "object" && Object.getPrototypeOf(val) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return val;
}

export function watchGrowthAssessment(
  userId: string,
  cb: (docData: GrowthAssessmentDoc | null) => void,
): Unsubscribe {
  const cached = getCachedGrowthAssessment(userId);
  if (cached) cb(cached);

  return onSnapshot(
    doc(db, COL, userId),
    (snap) => {
      if (!snap.exists()) {
        cb(getCachedGrowthAssessment(userId));
        return;
      }
      const live = snap.data() as GrowthAssessmentDoc;
      writeCachedGrowthAssessment(userId, live);
      cb(live);
    },
    () => {
      // Graceful fallback to localStorage if rules aren't live yet or offline
      cb(getCachedGrowthAssessment(userId));
    },
  );
}

export async function persistGrowthAssessment(
  userId: string,
  nextDoc: GrowthAssessmentDoc,
): Promise<void> {
  const cleaned = stripUndefinedDeep(nextDoc);
  writeCachedGrowthAssessment(userId, cleaned);

  try {
    await setDoc(
      doc(db, COL, userId),
      {
        ...cleaned,
        user_id: userId,
        updated_at: serverTimestamp(),
      },
      { merge: true },
    );
  } catch (err) {
    console.warn(
      "[growth_assessments] saved locally (cloud sync pending):",
      err instanceof Error ? err.message : String(err),
    );
  }
}

export async function saveSpiritualCheckupResult(
  userId: string,
  existing: GrowthAssessmentDoc | null,
  nextSpiritual: SpiritualCheckupState,
  historyEntry: AssessmentHistoryEntry,
): Promise<GrowthAssessmentDoc> {
  // Automatically update current_score & status on any active GrowthTargets matching rechecked pillars/sub-shelves!
  const prevTargets = existing?.growth_targets ?? [];
  const updatedTargets: GrowthTargetItem[] = prevTargets.map((t) => {
    if (t.scope !== "spiritual") return t;
    const freshScore =
      (t.subcategory
        ? nextSpiritual.subcategory_scores[t.subcategory]
        : undefined) ??
      (t.pillar ? nextSpiritual.pillar_scores[t.pillar] : undefined);

    if (typeof freshScore !== "number") return t;
    const delta = freshScore - t.baseline_score;
    const isRecheck = freshScore !== t.current_score || historyEntry.kind === "spiritual_recheck";

    return {
      ...t,
      current_score: freshScore,
      recheck_count: isRecheck ? t.recheck_count + 1 : t.recheck_count,
      last_rechecked_at_ms: isRecheck ? Date.now() : t.last_rechecked_at_ms,
      status:
        delta >= 12 || freshScore >= 75
          ? "improved"
          : t.recheck_count >= 1 && delta <= 2
            ? "needs_new_angle"
            : "active",
    };
  });

  const nextHistory = [historyEntry, ...(existing?.history ?? [])].slice(0, 45);
  const nextDoc: GrowthAssessmentDoc = {
    user_id: userId,
    spiritual: nextSpiritual,
    life_areas: existing?.life_areas ?? null,
    growth_targets: updatedTargets,
    history: nextHistory,
  };

  await persistGrowthAssessment(userId, nextDoc);
  return nextDoc;
}

export async function saveLifeAreaPulseResult(
  userId: string,
  existing: GrowthAssessmentDoc | null,
  nextLife: LifeAreaPulseState,
  historyEntry: AssessmentHistoryEntry,
): Promise<GrowthAssessmentDoc> {
  const prevTargets = existing?.growth_targets ?? [];
  const updatedTargets: GrowthTargetItem[] = prevTargets.map((t) => {
    if (t.scope !== "life" || !t.room) return t;
    const freshScore = nextLife.room_scores[t.room];
    if (typeof freshScore !== "number") return t;
    const delta = freshScore - t.baseline_score;
    return {
      ...t,
      current_score: freshScore,
      recheck_count: t.recheck_count + 1,
      last_rechecked_at_ms: Date.now(),
      status:
        delta >= 12 || freshScore >= 75
          ? "improved"
          : t.recheck_count >= 1 && delta <= 2
            ? "needs_new_angle"
            : "active",
    };
  });

  const nextHistory = [historyEntry, ...(existing?.history ?? [])].slice(0, 45);
  const nextDoc: GrowthAssessmentDoc = {
    user_id: userId,
    spiritual: existing?.spiritual ?? null,
    life_areas: nextLife,
    growth_targets: updatedTargets,
    history: nextHistory,
  };

  await persistGrowthAssessment(userId, nextDoc);
  return nextDoc;
}

export async function upsertGrowthTarget(
  userId: string,
  existing: GrowthAssessmentDoc | null,
  target: Omit<
    GrowthTargetItem,
    "id" | "recheck_count" | "status" | "started_at_ms"
  >,
): Promise<GrowthAssessmentDoc> {
  const prev = existing?.growth_targets ?? [];
  const matchIdx = prev.findIndex(
    (t) =>
      (target.book_id && t.book_id === target.book_id) ||
      t.book_title.toLowerCase() === target.book_title.toLowerCase(),
  );

  let nextTargets: GrowthTargetItem[];
  if (matchIdx >= 0) {
    nextTargets = prev.map((t, i) =>
      i === matchIdx
        ? {
            ...t,
            ...target,
          }
        : t,
    );
  } else {
    const item: GrowthTargetItem = {
      ...target,
      id: `gt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      recheck_count: 0,
      status: "active",
      started_at_ms: Date.now(),
    };
    nextTargets = [item, ...prev].slice(0, 35);
  }

  const nextDoc: GrowthAssessmentDoc = {
    user_id: userId,
    spiritual: existing?.spiritual ?? null,
    life_areas: existing?.life_areas ?? null,
    growth_targets: nextTargets,
    history: existing?.history ?? [],
  };
  await persistGrowthAssessment(userId, nextDoc);
  return nextDoc;
}

export async function removeGrowthTarget(
  userId: string,
  existing: GrowthAssessmentDoc | null,
  targetId: string,
): Promise<GrowthAssessmentDoc> {
  const nextDoc: GrowthAssessmentDoc = {
    user_id: userId,
    spiritual: existing?.spiritual ?? null,
    life_areas: existing?.life_areas ?? null,
    growth_targets: (existing?.growth_targets ?? []).filter(
      (t) => t.id !== targetId,
    ),
    history: existing?.history ?? [],
  };
  await persistGrowthAssessment(userId, nextDoc);
  return nextDoc;
}
