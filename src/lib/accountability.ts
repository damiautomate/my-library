"use client";

import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "./firebase/client";
import { localYmd } from "./passport";
import type {
  AccountabilityLog,
  AccountabilityLogDoc,
  AccountabilityThreadDoc,
  CoachMessage,
} from "./types";

const LOGS_COL = "accountability_logs";
const THREADS_COL = "accountability_threads";

export function watchAccountabilityLogs(
  userId: string,
  cb: (logs: AccountabilityLog[]) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, LOGS_COL), where("user_id", "==", userId)),
    (snap) => {
      const list = snap.docs.map(
        (d) => ({ id: d.id, ...(d.data() as AccountabilityLogDoc) }),
      );
      list.sort((a, b) => {
        const at = (a.created_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
        const bt = (b.created_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
        return bt - at;
      });
      cb(list);
    },
    (err) => {
      console.warn("[accountability] watchAccountabilityLogs error:", err);
    },
  );
}

export function watchCoachThread(
  userId: string,
  cb: (thread: AccountabilityThreadDoc | null) => void,
): Unsubscribe {
  const ref = doc(db, THREADS_COL, `${userId}_coach`);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        cb(null);
        return;
      }
      cb(snap.data() as AccountabilityThreadDoc);
    },
    (err) => {
      console.warn("[accountability] watchCoachThread error:", err);
    },
  );
}

export async function saveCoachThread(
  userId: string,
  patch: {
    active_commitment?: string;
    PreferredCheckInTime?: string;
    messages?: CoachMessage[];
  },
): Promise<void> {
  const ref = doc(db, THREADS_COL, `${userId}_coach`);
  const payload: Record<string, unknown> = {
    user_id: userId,
    updated_at: serverTimestamp(),
  };
  if (patch.active_commitment !== undefined) {
    payload.active_commitment = patch.active_commitment;
  }
  if (patch.PreferredCheckInTime !== undefined) {
    payload.PreferredCheckInTime = patch.PreferredCheckInTime;
  }
  if (patch.messages !== undefined) {
    payload.messages = patch.messages.slice(-80);
  }
  await setDoc(ref, payload, { merge: true });
}

export async function logCoachCheckIn(
  userId: string,
  data: {
    mood_or_obstacle?: string;
    takeaway?: string;
    coach_reply?: string;
  },
): Promise<void> {
  const payload: Record<string, unknown> = {
    user_id: userId,
    kind: "coach_checkin",
    date_ymd: localYmd(new Date()),
    created_at: serverTimestamp(),
  };
  if (data.mood_or_obstacle) payload.mood_or_obstacle = data.mood_or_obstacle;
  if (data.takeaway) payload.takeaway = data.takeaway;
  if (data.coach_reply) payload.coach_reply = data.coach_reply;
  await addDoc(collection(db, LOGS_COL), payload);
}
