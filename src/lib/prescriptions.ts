"use client";

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "./firebase/client";
import type {
  BookWishlistDoc,
  BookWishlistItem,
  PrescribedBookItem,
  PrescriberMessage,
  Prescription,
  PrescriptionDoc,
  PrescriptionStatus,
} from "./types";

const RX_COL = "prescriptions";
const WISH_COL = "book_wishlist";

export function watchUserPrescriptions(
  userId: string,
  cb: (items: Prescription[]) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, RX_COL), where("user_id", "==", userId)),
    (snap) => {
      const list = snap.docs.map(
        (d) => ({ id: d.id, ...(d.data() as PrescriptionDoc) }),
      );
      list.sort((a, b) => {
        const am = (a.updated_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
        const bm = (b.updated_at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
        return bm - am;
      });
      cb(list);
    },
    (err) => {
      console.warn("[prescriptions] watchUserPrescriptions error:", err);
    },
  );
}

export async function createPrescription(
  userId: string,
  data: {
    title: string;
    challenge_category: string;
    status: PrescriptionStatus;
    messages: PrescriberMessage[];
    diagnosis?: string;
    items?: PrescribedBookItem[];
    total_course_length?: string;
    signs_of_progress?: string[];
    follow_up_note?: string;
  },
): Promise<string> {
  const payload: Record<string, unknown> = {
    user_id: userId,
    title: data.title,
    challenge_category: data.challenge_category,
    status: data.status,
    messages: data.messages,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };
  if (data.diagnosis !== undefined) payload.diagnosis = data.diagnosis;
  if (data.items !== undefined) payload.items = data.items;
  if (data.total_course_length !== undefined)
    payload.total_course_length = data.total_course_length;
  if (data.signs_of_progress !== undefined)
    payload.signs_of_progress = data.signs_of_progress;
  if (data.follow_up_note !== undefined)
    payload.follow_up_note = data.follow_up_note;

  const ref = await addDoc(collection(db, RX_COL), payload);
  return ref.id;
}

export async function updatePrescription(
  prescriptionId: string,
  patch: Partial<Omit<PrescriptionDoc, "user_id" | "created_at">>,
): Promise<void> {
  const clean: Record<string, unknown> = { updated_at: serverTimestamp() };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) clean[k] = v;
  }
  await updateDoc(doc(db, RX_COL, prescriptionId), clean);
}

export async function deletePrescription(prescriptionId: string): Promise<void> {
  await deleteDoc(doc(db, RX_COL, prescriptionId));
}

// ---------------------------------------------------------------------------
// Missing Books Acquisition Wishlist
// ---------------------------------------------------------------------------

export function watchUserWishlist(
  userId: string,
  cb: (items: BookWishlistItem[]) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, WISH_COL), where("user_id", "==", userId)),
    (snap) => {
      const list = snap.docs.map(
        (d) => ({ id: d.id, ...(d.data() as BookWishlistDoc) }),
      );
      list.sort((a, b) => {
        if (a.status !== b.status) return a.status === "wanted" ? -1 : 1;
        const pri = { urgent: 0, high: 1, normal: 2 };
        return (pri[a.priority] ?? 2) - (pri[b.priority] ?? 2);
      });
      cb(list);
    },
    (err) => {
      console.warn("[prescriptions] watchUserWishlist error:", err);
    },
  );
}

export async function addWishlistItem(
  userId: string,
  item: {
    title: string;
    authors: string[];
    why_needed: string;
    source: "prescriber" | "balanced_plan" | "manual";
    prescription_id?: string | null;
    suggested_room?: BookWishlistDoc["suggested_room"];
    suggested_domain?: BookWishlistDoc["suggested_domain"];
    priority?: "urgent" | "high" | "normal";
  },
): Promise<string> {
  const payload: Record<string, unknown> = {
    user_id: userId,
    title: item.title.trim(),
    authors: item.authors,
    why_needed: item.why_needed.trim(),
    source: item.source,
    priority: item.priority ?? "high",
    status: "wanted",
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };
  if (item.prescription_id !== undefined)
    payload.prescription_id = item.prescription_id;
  if (item.suggested_room !== undefined)
    payload.suggested_room = item.suggested_room;
  if (item.suggested_domain !== undefined)
    payload.suggested_domain = item.suggested_domain;

  const ref = await addDoc(collection(db, WISH_COL), payload);
  return ref.id;
}

export async function updateWishlistItem(
  wishId: string,
  patch: Partial<Omit<BookWishlistDoc, "user_id" | "created_at">>,
): Promise<void> {
  const clean: Record<string, unknown> = { updated_at: serverTimestamp() };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) clean[k] = v;
  }
  await updateDoc(doc(db, WISH_COL, wishId), clean);
}

export async function deleteWishlistItem(wishId: string): Promise<void> {
  await deleteDoc(doc(db, WISH_COL, wishId));
}
