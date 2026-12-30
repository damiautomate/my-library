"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUp,
  Bell,
  BookOpen,
  Brain,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  Copy,
  EyeOff,
  Flame,
  HeartHandshake,
  ImagePlus,
  MessageCircle,
  Mic,
  MicOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Target,
  Trash2,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import { doc, onSnapshot } from "firebase/firestore";
import { Header } from "@/components/library/Header";
import { AuthGuard } from "@/components/library/AuthGuard";
import { BookCover } from "@/components/library/BookCover";
import {
  AiChatMessage,
  AiErrorBanner,
  AiThinkingRow,
} from "@/components/ui/AiChatMessage";
import { Button } from "@/components/ui/Button";
import { StudioDialog } from "@/components/ui/StudioDialog";
import { useAuth } from "@/contexts/AuthContext";
import { db } from "@/lib/firebase/client";
import { listBooks } from "@/lib/books";
import { watchUserProgress } from "@/lib/progress";
import {
  createNote,
  deleteNote,
  emptyAnchor,
  isRecallDismissed,
  noteTypeMeta,
  RECALL_DISMISSED_MS,
  recallSortHash,
  toggleNoteDone,
  updateNote,
  watchAllUserNotes,
} from "@/lib/notes";
import { computeStreaks, localYmd } from "@/lib/passport";
import {
  DAY_LABELS,
  watchReadingSprints,
  watchTimetableSlots,
  whatsappDeepLink,
} from "@/lib/planning";
import {
  logCoachCheckIn,
  saveCoachThread,
  watchAccountabilityLogs,
  watchCoachThread,
} from "@/lib/accountability";
import { LIFE_DOMAINS, domainLabel, type LifeDomain } from "@/lib/taxonomy";
import type {
  AccountabilityLog,
  AccountabilityThreadDoc,
  Book,
  CoachMessage,
  CoachNudgeMode,
  CoachNudgeStyle,
  Note,
  PendingCoachFollowUp,
  ReadingProgressDoc,
  ReadingSprint,
  TimetableSlot,
  UserDoc,
} from "@/lib/types";

type CoachTab = "coach" | "actions" | "recall";

const QUICK_CHECKINS = [
  {
    label: "Completed today's reading",
    sub: "Share what landed with you",
    icon: CheckCircle2,
    badge: "bg-emerald-500/12 text-emerald-600",
    prompt: "I completed today's reading block! Here's what stayed with me:",
    sendImmediate: false,
  },
  {
    label: "Missed today — need a reset",
    sub: "Troubleshoot without guilt",
    icon: RefreshCw,
    badge: "bg-amber-500/12 text-amber-600",
    prompt:
      "I missed my reading block today and feel a bit scattered. Help me troubleshoot what got in the way and pick one small, realistic reset for tomorrow.",
    sendImmediate: true,
  },
  {
    label: "Redesign my schedule",
    sub: "Align blocks with real energy",
    icon: Calendar,
    badge: "bg-blue-500/12 text-blue-600",
    prompt:
      "My current reading schedule has been colliding with my actual energy and work hours. Help me redesign a more sustainable daily commitment.",
    sendImmediate: true,
  },
  {
    label: "Weekly reflection review",
    sub: "Audit sessions & open actions",
    icon: Target,
    badge: "bg-violet-500/12 text-violet-600",
    prompt:
      "Look at my recent reading sessions and open action items, and walk me through a short, honest weekly check-in.",
    sendImmediate: true,
  },
];

export default function CoachHubPage() {
  return (
    <AuthGuard>
      <Header />
      <CoachHubWorkspace />
    </AuthGuard>
  );
}

function CoachHubWorkspace() {
  const { firebaseUser, userDoc, isAdmin } = useAuth();

  const [tab, setTab] = useState<CoachTab>("coach");
  const [books, setBooks] = useState<Book[]>([]);
  const [progressDocs, setProgressDocs] = useState<ReadingProgressDoc[]>([]);
  const [allNotes, setAllNotes] = useState<Note[]>([]);
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [sprints, setSprints] = useState<ReadingSprint[]>([]);
  const [logs, setLogs] = useState<AccountabilityLog[]>([]);
  const [thread, setThread] = useState<AccountabilityThreadDoc | null>(null);
  const [liveUser, setLiveUser] = useState<UserDoc | null>(null);

  // Coach chat & commitment modal
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);
  const [lastCoachPrompt, setLastCoachPrompt] = useState<string | null>(null);
  const [commitmentModalOpen, setCommitmentModalOpen] = useState(false);
  const [checkoutsModalOpen, setCheckoutsModalOpen] = useState(false);
  const [commitmentDraft, setCommitmentDraft] = useState("");
  const [checkInTimeDraft, setCheckInTimeDraft] = useState("20:00");
  const [commitmentInit, setCommitmentInit] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Live Voice Talk with Coach (Web Speech mic + free Edge Neural TTS reply!)
  const [voiceRepliesOn, setVoiceRepliesOn] = useState(false);
  const [micRecording, setMicRecording] = useState(false);
  const [speakingIdx, setSpeakingIdx] = useState<number | null>(null);
  const coachAudioRef = useRef<HTMLAudioElement | null>(null);
  const coachBlobUrlRef = useRef<string | null>(null);
  const coachRecogRef = useRef<{ stop?: () => void } | null>(null);

  // WhatsApp AI Bridge Setup & Live Test Modal
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [waLoading, setWaLoading] = useState(false);
  const [waSaving, setWaSaving] = useState(false);
  const [waTesting, setWaTesting] = useState<null | "text" | "voice" | "nudge">(null);
  const [waTemplateLoading, setWaTemplateLoading] = useState(false);
  const [waStatus, setWaStatus] = useState<{
    configured: boolean;
    coachPhoneDisplay?: string;
    coachWaMeUrl?: string;
    hasAccessToken?: boolean;
    hasPhoneNumberId?: boolean;
    hasVerifyToken?: boolean;
    hasAppSecret?: boolean;
    webhookUrl?: string;
    metaProbe?: {
      ok: boolean;
      displayPhone?: string;
      verifiedName?: string;
      status?: string;
      accountMode?: string;
      error?: string;
    } | null;
    utilityTemplate?: {
      ok: boolean;
      templateName: string;
      status: "APPROVED" | "PENDING" | "REJECTED" | "MISSING" | "UNKNOWN";
      id?: string;
      created?: boolean;
      error?: string;
    } | null;
    lastWebhook?: {
      lastEventAtIso?: string;
      lastEventKind?: string;
      lastSendOk?: boolean;
      lastSendError?: string | null;
      lastAiError?: string | null;
    } | null;
  } | null>(null);
  const [waStatusErr, setWaStatusErr] = useState<string | null>(null);
  const [waPhoneDraft, setWaPhoneDraft] = useState("");
  const [waNicknameDraft, setWaNicknameDraft] = useState("");
  const [waTierDraft, setWaTierDraft] = useState<"flagship" | "smart" | "fast">("flagship");
  const [waTierSaving, setWaTierSaving] = useState(false);
  const [waVoiceDraft, setWaVoiceDraft] = useState("Andrew");
  const [waVoiceModeDraft, setWaVoiceModeDraft] = useState<"on_voice" | "always" | "text_only">("on_voice");
  const [waNudgeModeDraft, setWaNudgeModeDraft] = useState<CoachNudgeMode>("off");
  const [waNudgeStyleDraft, setWaNudgeStyleDraft] = useState<CoachNudgeStyle>("smart_mix");
  const [waNudgeVoiceDraft, setWaNudgeVoiceDraft] = useState(false);
  const [waQuietStartDraft, setWaQuietStartDraft] = useState("22:30");
  const [waQuietEndDraft, setWaQuietEndDraft] = useState("06:30");
  const [waMutedUntilMs, setWaMutedUntilMs] = useState(0);
  const [waLastUserWaMs, setWaLastUserWaMs] = useState(0);
  const [waNudgesToday, setWaNudgesToday] = useState(0);
  const [waUnansweredNudges, setWaUnansweredNudges] = useState(0);
  const [waPendingFollowUps, setWaPendingFollowUps] = useState<PendingCoachFollowUp[]>([]);
  const [waTestMsg, setWaTestMsg] = useState<string | null>(null);

  // Web Coach photo/screenshot attachment (click or Ctrl+V paste!)
  const [pendingImages, setPendingImages] = useState<
    Array<{ mimeType: string; base64: string; previewUrl: string }>
  >([]);
  const coachImgInputRef = useRef<HTMLInputElement | null>(null);

  // Recall rotation, hidden items, and editable Turn-Into-Action modal
  const [recallShuffleSeed, setRecallShuffleSeed] = useState<number>(() => {
    const d = new Date();
    return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  });
  const [showHiddenRecall, setShowHiddenRecall] = useState(false);
  const [expandedCoachNoteIds, setExpandedCoachNoteIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [promoteNote, setPromoteNote] = useState<Note | null>(null);
  const [promoteActionText, setPromoteActionText] = useState("");
  const [promoteDueDate, setPromoteDueDate] = useState("");
  const [promoteDomain, setPromoteDomain] = useState<LifeDomain | "">("");
  const [savingPromote, setSavingPromote] = useState(false);

  // Things-3-style Quick Action Bar + filters
  const [actionFilter, setActionFilter] = useState<"open" | "done" | "all">(
    "open",
  );
  const [domainFilter, setDomainFilter] = useState<string>("all");
  const [newActionBody, setNewActionBody] = useState("");
  const [showActionOptions, setShowActionOptions] = useState(false);
  const [newActionBookId, setNewActionBookId] = useState("");
  const [newActionDue, setNewActionDue] = useState("");
  const [newActionDomain, setNewActionDomain] = useState<LifeDomain | "">("");

  useEffect(() => {
    listBooks({ status: "published" }).then(setBooks).catch(() => {});
  }, []);

  useEffect(() => {
    if (!firebaseUser) return;
    const unsubs = [
      watchUserProgress(firebaseUser.uid, setProgressDocs),
      watchAllUserNotes(firebaseUser.uid, setAllNotes),
      watchTimetableSlots(firebaseUser.uid, setSlots),
      watchReadingSprints(firebaseUser.uid, setSprints),
      watchAccountabilityLogs(firebaseUser.uid, setLogs),
      watchCoachThread(firebaseUser.uid, setThread),
      onSnapshot(
        doc(db, "users", firebaseUser.uid),
        (snap) => {
          if (snap.exists()) setLiveUser(snap.data() as UserDoc);
        },
        (err) => console.warn("[coach] user snapshot error:", err),
      ),
    ];
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser]);

  useEffect(() => {
    if (!commitmentInit && thread) {
      setCommitmentDraft(thread.active_commitment ?? "");
      setCheckInTimeDraft(thread.PreferredCheckInTime ?? "20:00");
      setCommitmentInit(true);
    }
    if (thread?.coach_tier) {
      setWaTierDraft(
        thread.coach_tier === "smart" || thread.coach_tier === "fast"
          ? thread.coach_tier
          : "flagship",
      );
    }
    if (thread?.coach_voice) {
      setWaVoiceDraft(thread.coach_voice);
    }
  }, [thread, commitmentInit]);

  async function handleQuickSwitchCoachModel(nextTier: "flagship" | "smart" | "fast") {
    const prev = waTierDraft;
    setWaTierDraft(nextTier);
    if (!firebaseUser) return;
    setWaTierSaving(true);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch("/api/whatsapp/status", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ coachTier: nextTier }),
      });
      if (!res.ok) throw new Error("Could not switch AI model");
      const label =
        nextTier === "flagship"
          ? "💎 Claude Sonnet 5.6"
          : nextTier === "smart"
            ? "🧭 GPT-6.1 Terra"
            : "⚡ Claude Haiku 5.5";
      flash(`Coach AI (Web + WhatsApp) switched to ${label}`);
    } catch {
      setWaTierDraft(prev);
      flash("Could not save AI model change — please try again.");
    } finally {
      setWaTierSaving(false);
    }
  }

  const messages: CoachMessage[] = thread?.messages ?? [];

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, sending]);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 4000);
  }

  // Stop Coach TTS audio & SpeechRecognition mic on unmount
  useEffect(() => {
    return () => {
      try {
        coachAudioRef.current?.pause();
        if (coachBlobUrlRef.current) URL.revokeObjectURL(coachBlobUrlRef.current);
        coachRecogRef.current?.stop?.();
        coachRecogRef.current = null;
      } catch {}
    };
  }, []);

  async function speakCoachReply(text: string, idx: number, voiceOverride?: string) {
    if (!firebaseUser || !text.trim()) return;
    if (speakingIdx === idx) {
      coachAudioRef.current?.pause();
      setSpeakingIdx(null);
      return;
    }
    try {
      coachAudioRef.current?.pause();
      setSpeakingIdx(idx);
      const token = await firebaseUser.getIdToken();
      const cleaned = text
        .replace(/\*+/g, "")
        .replace(/[_`#>~]/g, "")
        .replace(/✅ Added to your Action Board:[\s\S]*$/i, "")
        .trim()
        .slice(0, 1400);
      const res = await fetch("/api/studio-tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          text: cleaned,
          voice: voiceOverride || waVoiceDraft || "Andrew",
          speed: 1.0,
        }),
      });
      if (!res.ok) throw new Error("Voice unavailable");
      const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
      if (!data.audioBase64) throw new Error("No audio returned");
      const binStr = atob(data.audioBase64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      const blob = new Blob([bytes], { type: data.mimeType || "audio/mpeg" });
      if (coachBlobUrlRef.current) URL.revokeObjectURL(coachBlobUrlRef.current);
      const url = URL.createObjectURL(blob);
      coachBlobUrlRef.current = url;
      const audio = coachAudioRef.current || new Audio();
      coachAudioRef.current = audio;
      audio.src = url;
      audio.onended = () => setSpeakingIdx(null);
      audio.onerror = () => setSpeakingIdx(null);
      await audio.play();
    } catch {
      setSpeakingIdx(null);
    }
  }

  function toggleCoachMic() {
    if (micRecording) {
      try {
        coachRecogRef.current?.stop?.();
      } catch {}
      setMicRecording(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      flash("Voice mic isn't supported in this browser — type your message or use WhatsApp Voice Notes!");
      return;
    }
    try {
      const rec = new SR();
      rec.lang = "en-US";
      rec.interimResults = false;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
          if (voiceRepliesOn) {
            void handleSendCoach(transcript);
          }
        }
      };
      rec.onerror = () => setMicRecording(false);
      rec.onend = () => setMicRecording(false);
      coachRecogRef.current = rec;
      setMicRecording(true);
      rec.start();
    } catch {
      setMicRecording(false);
    }
  }

  async function openWhatsAppBridgeModal() {
    setWaModalOpen(true);
    setWaTestMsg(null);
    setWaStatusErr(null);
    const localSaved =
      liveUser?.life_profile?.whatsapp_phone ||
      userDoc?.life_profile?.whatsapp_phone ||
      "";
    if (localSaved && !waPhoneDraft) setWaPhoneDraft(localSaved);
    if (!firebaseUser) return;
    setWaLoading(true);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch(`/api/whatsapp/status?t=${Date.now()}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Status check failed (HTTP ${res.status})`);
      }
      setWaStatus({
        configured: Boolean(data.configured),
        coachPhoneDisplay: String(data.coachPhoneDisplay || ""),
        coachWaMeUrl: String(data.coachWaMeUrl || ""),
        hasAccessToken: Boolean(data.hasAccessToken),
        hasPhoneNumberId: Boolean(data.hasPhoneNumberId),
        hasVerifyToken: Boolean(data.hasVerifyToken),
        hasAppSecret: Boolean(data.hasAppSecret),
        webhookUrl: String(
          data.webhookUrl || "https://my-library-gold.vercel.app/api/whatsapp/webhook",
        ),
        metaProbe: data.metaProbe ?? null,
        utilityTemplate: data.utilityTemplate ?? null,
        lastWebhook: data.lastWebhook ?? null,
      });
      setWaPhoneDraft(String(data.savedPhone || localSaved || ""));
      setWaNicknameDraft(String(data.coachNickname || ""));
      setWaTierDraft(
        data.coachTier === "smart" || data.coachTier === "fast"
          ? data.coachTier
          : "flagship",
      );
      setWaVoiceDraft(String(data.coachVoice || "Andrew"));
      setWaVoiceModeDraft(
        data.whatsappVoiceMode === "always" || data.whatsappVoiceMode === "text_only"
          ? data.whatsappVoiceMode
          : "on_voice",
      );
      setWaNudgeModeDraft(
        data.nudgeMode === "active" || data.nudgeMode === "gentle"
          ? data.nudgeMode
          : "off",
      );
      setWaNudgeStyleDraft(
        data.nudgeStyle === "followups_actions" || data.nudgeStyle === "reflections_gifts"
          ? data.nudgeStyle
          : "smart_mix",
      );
      setWaNudgeVoiceDraft(Boolean(data.nudgeVoice));
      setWaQuietStartDraft(String(data.nudgeQuietStart || "22:30"));
      setWaQuietEndDraft(String(data.nudgeQuietEnd || "06:30"));
      setWaMutedUntilMs(Number(data.nudgeMutedUntilMs || 0));
      setWaLastUserWaMs(Number(data.lastUserWhatsappAtMs || 0));
      setWaNudgesToday(Number(data.nudgesTodayCount || 0));
      setWaUnansweredNudges(Number(data.unansweredNudges || 0));
      setWaPendingFollowUps(
        Array.isArray(data.pendingFollowUps)
          ? (data.pendingFollowUps as PendingCoachFollowUp[])
          : [],
      );
    } catch (err) {
      setWaStatusErr(
        err instanceof Error ? err.message : "Could not check WhatsApp status",
      );
    } finally {
      setWaLoading(false);
    }
  }

  async function handleSaveWhatsAppPrefs(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || waSaving) return;
    setWaSaving(true);
    setWaTestMsg(null);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch("/api/whatsapp/status", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          whatsappPhone: waPhoneDraft.trim(),
          coachNickname: waNicknameDraft.trim(),
          coachTier: waTierDraft,
          coachVoice: waVoiceDraft,
          whatsappVoiceMode: waVoiceModeDraft,
          nudgeMode: waNudgeModeDraft,
          nudgeStyle: waNudgeStyleDraft,
          nudgeVoice: waNudgeVoiceDraft,
          nudgeQuietStart: waQuietStartDraft,
          nudgeQuietEnd: waQuietEndDraft,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      flash("Saved your WhatsApp AI Coach & Proactive Nudge preferences!");
    } catch (err) {
      setWaTestMsg(err instanceof Error ? err.message : "Could not save settings");
    } finally {
      setWaSaving(false);
    }
  }

  async function handleSendSmartNudgeNow() {
    if (!firebaseUser || waTesting) return;
    setWaTesting("nudge");
    setWaTestMsg(null);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch("/api/whatsapp/nudge-tick", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ forceNow: true }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.result?.error || data.error || `HTTP ${res.status}`);
      }
      const r = data.result as {
        sent?: boolean;
        deliveryMode?: string;
        skippedReason?: string;
        signal?: { kind?: string; score?: number; headline?: string } | null;
        voiceSent?: boolean;
        templateStatus?: string;
      };
      if (r.sent) {
        const modeLabel =
          r.deliveryMode === "whatsapp_template"
            ? "Utility Template (>24h re-engagement — tap 'Yes, let's talk' on WhatsApp!)"
            : `Live Smart Nudge${r.voiceSent ? " + Voice Note" : ""}`;
        setWaTestMsg(
          `⚡ Sent ${modeLabel} · Signal: ${r.signal?.headline || r.signal?.kind || "smart check-in"}`,
        );
        setWaNudgesToday((c) => c + 1);
      } else {
        const why = r.skippedReason || "no high-value signal";
        setWaTestMsg(
          `ℹ️ Nudge stayed silent (${why})${r.templateStatus ? ` · Template: ${r.templateStatus}` : ""}${r.signal?.headline ? ` · Top signal: ${r.signal.headline}` : ""}`,
        );
      }
    } catch (err) {
      setWaTestMsg(`⚠️ ${err instanceof Error ? err.message : "Smart nudge failed"}`);
    } finally {
      setWaTesting(null);
    }
  }

  async function handleDismissFollowUp(id: string) {
    if (!firebaseUser) return;
    setWaPendingFollowUps((prev) => prev.filter((f) => f.id !== id));
    try {
      const token = await firebaseUser.getIdToken();
      await fetch("/api/whatsapp/status", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ dismissFollowUpId: id }),
      });
    } catch {}
  }

  async function handleResumeNudges() {
    if (!firebaseUser) return;
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch("/api/whatsapp/status", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ clearMute: true }),
      });
      if (res.ok) {
        setWaMutedUntilMs(0);
        setWaUnansweredNudges(0);
        flash("Proactive Coach nudges resumed!");
      }
    } catch {}
  }

  async function handleSetupUtilityTemplate() {
    if (!firebaseUser || waTemplateLoading) return;
    setWaTemplateLoading(true);
    setWaTestMsg(null);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch("/api/whatsapp/status", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: "setup_template" }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setWaStatus((prev) => (prev ? { ...prev, utilityTemplate: data } : prev));
      setWaTestMsg(
        data.status === "APPROVED"
          ? `✅ Utility Template "${data.templateName}" is APPROVED & ready for >24h re-engagement!`
          : data.created
            ? `📨 Submitted Utility Template "${data.templateName}" to Meta (${data.status}) — Meta usually approves Utility templates in 1–5 minutes!`
            : `ℹ️ Utility Template "${data.templateName}" status: ${data.status}`,
      );
    } catch (err) {
      setWaTestMsg(`⚠️ ${err instanceof Error ? err.message : "Template setup failed"}`);
    } finally {
      setWaTemplateLoading(false);
    }
  }

  async function handleSendWhatsAppTest(sendVoice: boolean) {
    if (!firebaseUser || waTesting) return;
    setWaTesting(sendVoice ? "voice" : "text");
    setWaTestMsg(null);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch("/api/whatsapp/checkin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          sendVoice,
          phoneOverride: waPhoneDraft.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setWaTestMsg(
        sendVoice
          ? "✅ Sent live AI text + Neural Voice Note to your WhatsApp!"
          : "✅ Sent live AI check-in message to your WhatsApp!",
      );
    } catch (err) {
      setWaTestMsg(`⚠️ ${err instanceof Error ? err.message : "Failed to send"}`);
    } finally {
      setWaTesting(null);
    }
  }

  const bookMap = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);
  const streaks = useMemo(
    () => computeStreaks(liveUser?.reading_days ?? userDoc?.reading_days),
    [liveUser, userDoc],
  );

  const actionNotes = useMemo(() => {
    return allNotes
      .filter((n) => n.type === "action" || n.type === "exercise")
      .sort((a, b) => {
        const aDone = Boolean(a.done);
        const bDone = Boolean(b.done);
        if (aDone !== bDone) return aDone ? 1 : -1;
        if (a.due_date && b.due_date)
          return a.due_date.localeCompare(b.due_date);
        if (a.due_date) return -1;
        if (b.due_date) return 1;
        return (b.order ?? 0) - (a.order ?? 0);
      });
  }, [allNotes]);

  const openActionsCount = useMemo(
    () => actionNotes.filter((a) => !a.done).length,
    [actionNotes],
  );

  const visibleActions = useMemo(() => {
    return actionNotes.filter((n) => {
      if (actionFilter === "open" && n.done) return false;
      if (actionFilter === "done" && !n.done) return false;
      if (domainFilter !== "all") {
        const effectiveDom =
          n.life_domain ?? bookMap.get(n.book_id)?.life_domains?.[0];
        if (effectiveDom !== domainFilter) return false;
      }
      return true;
    });
  }, [actionNotes, actionFilter, domainFilter, bookMap]);

  const { recallDeck, hiddenRecallNotes } = useMemo(() => {
    const recallTypes = new Set([
      "insight",
      "highlight",
      "meditation",
      "reflection",
      "summary",
    ]);
    const eligible = allNotes.filter(
      (n) => recallTypes.has(n.type) && (n.body?.trim() || n.quote?.trim()),
    );
    const hidden = eligible.filter((n) => isRecallDismissed(n));
    const active = eligible.filter((n) => !isRecallDismissed(n));

    // Bucket by spaced-repetition tier (due >12h ago vs reviewed recently), then rotate by daily+shuffle seed!
    const twelveHoursAgo = Date.now() - 12 * 60 * 60 * 1000;
    const sorted = [...active].sort((a, b) => {
      const aRecent = (a.last_recalled_ms ?? 0) > twelveHoursAgo ? 1 : 0;
      const bRecent = (b.last_recalled_ms ?? 0) > twelveHoursAgo ? 1 : 0;
      if (aRecent !== bRecent) return aRecent - bRecent;
      return (
        recallSortHash(a.id, recallShuffleSeed) -
        recallSortHash(b.id, recallShuffleSeed)
      );
    });
    return {
      recallDeck: sorted,
      hiddenRecallNotes: hidden,
    };
  }, [allNotes, recallShuffleSeed]);

  const sessionCheckouts = useMemo(
    () => logs.filter((l) => l.kind === "session_checkout"),
    [logs],
  );

  async function handleSaveCommitment(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser) return;
    await saveCoachThread(firebaseUser.uid, {
      active_commitment: commitmentDraft.trim(),
      PreferredCheckInTime: checkInTimeDraft,
    });
    setCommitmentModalOpen(false);
    flash("Saved your reading commitment & daily check-in time.");
  }

  function attachCoachImageFiles(files: FileList | File[]) {
    const arr = Array.from(files).filter((f) => f.type.startsWith("image/")).slice(0, 2);
    for (const f of arr) {
      if (f.size > 6 * 1024 * 1024) {
        flash("Image must be under 6 MB");
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || "");
        const b64 = dataUrl.replace(/^data:[^;]+;base64,/, "");
        if (b64) {
          setPendingImages((prev) =>
            [...prev, { mimeType: f.type || "image/jpeg", base64: b64, previewUrl: dataUrl }].slice(0, 3),
          );
        }
      };
      reader.readAsDataURL(f);
    }
  }

  async function handleSendCoach(textOverride?: string) {
    if (!firebaseUser || sending) return;
    const text = (textOverride ?? input).trim();
    const attached = pendingImages;
    if (!text && attached.length === 0) return;

    const displayUserText =
      attached.length > 0
        ? `🖼️ [${attached.length} photo${attached.length > 1 ? "s" : ""}] ${text || "Look at this image"}`
        : text;

    setCoachError(null);
    setLastCoachPrompt(text || "Look at this image");
    setSending(true);
    setInput("");
    setPendingImages([]);

    const nextMessages: CoachMessage[] = [
      ...messages,
      { role: "user", content: displayUserText, created_at_ms: Date.now() },
    ];

    try {
      const todayDow = new Date().getDay();
      const todaySlotStrings = slots
        .filter((s) => s.active && s.days_of_week.includes(todayDow))
        .map(
          (s) =>
            `${s.start_time} ${s.label} (${s.duration_minutes}m${
              s.book_title ? `, ${s.book_title}` : ""
            })`,
        );

      const sprintStrings = sprints
        .filter((s) => s.status === "active")
        .map(
          (s) =>
            `${s.title} (${s.blocks.filter((b) => b.completed).length}/${
              s.blocks.length
            } blocks done)`,
        );

      const checkoutStrings = logs.slice(0, 5).map((l) => {
        if (l.kind === "session_checkout") {
          return `${l.date_ymd}: Read "${l.book_title ?? "book"}" (${
            l.minutes_read ?? 0
          }m, ${l.pages_read ?? 0} pp.) — Takeaway: ${l.takeaway ?? "(none)"}`;
        }
        return `${l.date_ymd}: Check-in — ${
          l.takeaway ?? l.mood_or_obstacle ?? ""
        }`;
      });

      const currentlyReading = progressDocs
        .filter((p) => p.status === "currently_reading")
        .map((p) => bookMap.get(p.book_id)?.title)
        .filter((t): t is string => Boolean(t));

      const token = await firebaseUser.getIdToken();
      const res = await fetch("/api/accountability", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          voiceMode: voiceRepliesOn,
          images: attached.map((img) => ({ mimeType: img.mimeType, base64: img.base64 })),
          messages: nextMessages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
          context: {
            displayName: userDoc?.display_name,
            activeCommitment: thread?.active_commitment ?? commitmentDraft,
            checkInTime: thread?.PreferredCheckInTime ?? checkInTimeDraft,
            todaySlots: todaySlotStrings,
            activeSprints: sprintStrings,
            recentCheckouts: checkoutStrings,
            openActionsCount,
            currentlyReading,
            currentStreak: streaks.current,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok)
        throw new Error(data.error || `Request failed (${res.status})`);

      const replyText = String(data.reply || "").trim();
      const finalMessages: CoachMessage[] = [
        ...nextMessages,
        { role: "coach", content: replyText, created_at_ms: Date.now() },
      ];

      await saveCoachThread(firebaseUser.uid, { messages: finalMessages });
      await logCoachCheckIn(firebaseUser.uid, {
        mood_or_obstacle: displayUserText.slice(0, 600),
        coach_reply: replyText.slice(0, 1200),
      });
      if (Array.isArray(data.confirmations) && data.confirmations.length > 0) {
        flash(String(data.confirmations[0]));
      } else if (data.newActionItem) {
        flash(`✅ Added action to your Action Board: "${data.newActionItem}"`);
      }
      if (voiceRepliesOn && replyText) {
        void speakCoachReply(replyText, finalMessages.length - 1, data.coachVoice);
      }
      setLastCoachPrompt(null);
    } catch (err) {
      setCoachError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  }

  async function handleAddManualAction(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || !newActionBody.trim()) return;
    const bookId = newActionBookId || books[0]?.id || "general";
    const linkedBook = bookMap.get(bookId);
    await createNote(firebaseUser.uid, bookId, {
      type: "action",
      body: newActionBody.trim(),
      done: false,
      due_date: newActionDue || null,
      life_domain: (newActionDomain ||
        linkedBook?.life_domains?.[0] ||
        null) as LifeDomain | null,
      anchor: emptyAnchor("manual"),
    });
    setNewActionBody("");
    setNewActionDue("");
    setShowActionOptions(false);
    flash("Added to your Action Checklist.");
  }

  async function handleMarkRecalled(note: Note) {
    await updateNote(note.id, {
      last_recalled_ms: Date.now(),
      recall_count: (note.recall_count ?? 0) + 1,
    });
    flash("Reviewed — rotated to your next spaced review.");
  }

  async function handleHideFromRecall(note: Note) {
    await updateNote(note.id, {
      last_recalled_ms: RECALL_DISMISSED_MS,
    });
    flash("Removed from Daily Recall (note stays safe in your book notebook).");
  }

  async function handleRestoreToRecall(note: Note) {
    await updateNote(note.id, {
      last_recalled_ms: 0,
    });
    flash("Restored card to Daily Recall.");
  }

  async function handleDeleteRecallNote(note: Note) {
    await deleteNote(note.id);
    flash("Deleted note permanently.");
  }

  function openPromoteToAction(note: Note) {
    setPromoteNote(note);
    setPromoteActionText("");
    setPromoteDueDate("");
    setPromoteDomain(
      (note.life_domain ??
        bookMap.get(note.book_id)?.life_domains?.[0] ??
        "") as LifeDomain | "",
    );
  }

  async function handleConfirmPromoteToAction(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || !promoteNote || !promoteActionText.trim() || savingPromote) {
      return;
    }
    setSavingPromote(true);
    try {
      await createNote(firebaseUser.uid, promoteNote.book_id, {
        type: "action",
        quote: (promoteNote.quote || promoteNote.body || "").slice(0, 600),
        body: promoteActionText.trim(),
        done: false,
        due_date: promoteDueDate || null,
        life_domain: (promoteDomain ||
          promoteNote.life_domain ||
          bookMap.get(promoteNote.book_id)?.life_domains?.[0] ||
          null) as LifeDomain | null,
        anchor: promoteNote.anchor,
      });
      setPromoteNote(null);
      setPromoteActionText("");
      setPromoteDueDate("");
      flash("Saved your action item to the Action Board!");
    } finally {
      setSavingPromote(false);
    }
  }

  function buildWhatsAppCheckInReport(): string {
    const today = localYmd(new Date());
    const todayCheckouts = logs.filter(
      (l) => l.date_ymd === today && l.kind === "session_checkout",
    );
    const minsToday = todayCheckouts.reduce(
      (s, l) => s + (l.minutes_read ?? 0),
      0,
    );
    const lines = [
      `🤝 Reading Check-In (${today})`,
      thread?.active_commitment
        ? `Commitment: ${thread.active_commitment}`
        : null,
      `Rhythm: ${streaks.current}-day streak · ${minsToday} min logged today`,
      todayCheckouts[0]?.takeaway
        ? `Today's Takeaway: "${todayCheckouts[0].takeaway}"`
        : null,
      `Open Action Items: ${openActionsCount}`,
    ].filter(Boolean);
    return lines.join("\n");
  }

  const todayDow = new Date().getDay();
  const todaySlotCount = slots.filter(
    (s) => s.active && s.days_of_week.includes(todayDow),
  ).length;

  return (
    <main className="mx-auto max-w-4xl px-4 pb-24 pt-6 sm:px-6 lg:pt-8">
      {/* ================================================================= */}
      {/* CLEAN SEGMENTED PILLS + UTILITY ACTIONS                           */}
      {/* ================================================================= */}
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-parchment-100 p-1">
          <button
            type="button"
            onClick={() => setTab("coach")}
            className={
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all " +
              (tab === "coach"
                ? "bg-surface text-ink-900 shadow-2xs"
                : "text-ink-500 hover:text-ink-800")
            }
          >
            <HeartHandshake size={14} className="text-oxblood-600" />
            Coach
          </button>
          <button
            type="button"
            onClick={() => setTab("actions")}
            className={
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all " +
              (tab === "actions"
                ? "bg-surface text-ink-900 shadow-2xs"
                : "text-ink-500 hover:text-ink-800")
            }
          >
            <CheckSquare size={14} className="text-oxblood-600" />
            Actions
            {openActionsCount > 0 && (
              <span className="rounded-full bg-oxblood-50 px-1.5 py-0.5 text-[10px] font-bold text-oxblood-700">
                {openActionsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab("recall")}
            className={
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all " +
              (tab === "recall"
                ? "bg-surface text-ink-900 shadow-2xs"
                : "text-ink-500 hover:text-ink-800")
            }
          >
            <Brain size={14} className="text-oxblood-600" />
            Recall ({recallDeck.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {sessionCheckouts.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setCheckoutsModalOpen(true)}
            >
              Check-Outs ({sessionCheckouts.length})
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setCommitmentModalOpen(true)}
          >
            <Target size={13} />
            Commitment
          </Button>
          <button
            type="button"
            onClick={() => void openWhatsAppBridgeModal()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-forest-600/30 bg-forest-50 px-3 py-1.5 text-xs font-semibold text-forest-700 hover:bg-forest-100"
          >
            <MessageCircle size={13} />
            WhatsApp AI
          </button>
        </div>
      </header>

      {toast && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-forest-600/25 bg-forest-50 px-4 py-3 text-xs font-medium text-forest-700">
          <CheckCircle2 size={15} />
          {toast}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 1: ZERO-GUILT ACCOUNTABILITY COACH                            */}
      {/* ================================================================= */}
      {tab === "coach" && (
        <section className="space-y-6">
          {/* Compact Active Commitment Strip */}
          <div className="ml-card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-600">
                <Flame size={13} />
                {streaks.current}d
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-ink-900">
                  {thread?.active_commitment ||
                    "No written commitment yet — set a clear daily promise"}
                </p>
                <p className="text-[11px] text-ink-500">
                  {todaySlotCount} timetable block
                  {todaySlotCount === 1 ? "" : "s"} today (
                  {DAY_LABELS[todayDow]}) · Check-in{" "}
                  {thread?.PreferredCheckInTime ?? "20:00"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCommitmentModalOpen(true)}
              className="text-xs font-semibold text-oxblood-700 hover:underline"
            >
              {thread?.active_commitment ? "Edit" : "Set Commitment →"}
            </button>
          </div>

          {messages.length === 0 ? (
            <div className="space-y-6 py-4">
              <div className="space-y-2 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-oxblood-50 text-oxblood-600">
                  <HeartHandshake size={22} />
                </div>
                <h1 className="font-display text-3xl font-medium tracking-tight text-ink-900 sm:text-4xl">
                  How is your reading rhythm going?
                </h1>
                <p className="mx-auto max-w-md text-sm leading-relaxed text-ink-500">
                  Zero guilt, zero streak lectures. Share what stayed with you
                  today, or troubleshoot an obstacle together.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {QUICK_CHECKINS.map((q) => {
                  const Icon = q.icon;
                  return (
                    <button
                      key={q.label}
                      type="button"
                      onClick={() => {
                        if (q.sendImmediate) handleSendCoach(q.prompt);
                        else setInput(q.prompt + " ");
                      }}
                      className="ml-card group flex items-start gap-3.5 p-4 text-left transition-all hover:-translate-y-0.5 hover:border-oxblood-600/30 hover:shadow-paper-lg"
                    >
                      <span
                        className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl ${q.badge}`}
                      >
                        <Icon size={17} />
                      </span>
                      <div>
                        <p className="font-sans text-sm font-semibold text-ink-900 group-hover:text-oxblood-700">
                          {q.label}
                        </p>
                        <p className="mt-0.5 text-xs text-ink-500">{q.sub}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-6 pb-4">
              {messages.map((m, idx) => (
                <div key={idx} className="space-y-1">
                  <AiChatMessage
                    role={m.role === "user" ? "user" : "assistant"}
                    content={m.content}
                    assistantName="Accountability Coach"
                    assistantIcon={<HeartHandshake size={14} />}
                  />
                  {m.role === "coach" && (
                    <div className="flex items-center gap-2 pl-10">
                      <button
                        type="button"
                        onClick={() => void speakCoachReply(m.content, idx)}
                        className="inline-flex items-center gap-1 rounded-full border ml-hairline bg-surface px-2.5 py-0.5 text-[11px] font-medium text-ink-500 hover:bg-parchment-100 hover:text-ink-900"
                      >
                        {speakingIdx === idx ? (
                          <>
                            <Square size={10} className="text-oxblood-600" />
                            Stop Voice
                          </>
                        ) : (
                          <>
                            <Volume2 size={11} />
                            Listen
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              ))}

              <div className="flex flex-wrap gap-1.5 pl-10">
                {QUICK_CHECKINS.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => {
                      if (q.sendImmediate) void handleSendCoach(q.prompt);
                      else setInput(q.prompt + " ");
                    }}
                    className="rounded-full border ml-hairline bg-surface px-3 py-1 text-xs font-medium text-ink-600 transition-colors hover:bg-parchment-100 hover:text-ink-900"
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {sending && (
            <div className="mx-auto max-w-3xl">
              <AiThinkingRow
                icon={<HeartHandshake size={14} className="animate-pulse" />}
                label="Thinking with you…"
              />
            </div>
          )}

          {coachError && (
            <div className="mx-auto max-w-3xl">
              <AiErrorBanner
                message={coachError}
                onRetry={
                  lastCoachPrompt
                    ? () => void handleSendCoach(lastCoachPrompt)
                    : undefined
                }
              />
            </div>
          )}

          <div ref={chatEndRef} />

          {/* ChatGPT / Claude-Style Pill Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendCoach();
            }}
            className="sticky bottom-20 z-20 mx-auto max-w-3xl lg:bottom-5"
          >
            <div className="rounded-3xl border ml-hairline bg-surface/95 px-4 py-2.5 shadow-paper-lg backdrop-blur-md focus-within:border-oxblood-600/45">
              <input
                ref={coachImgInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) attachCoachImageFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              {pendingImages.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-2">
                  {pendingImages.map((img, idx) => (
                    <div
                      key={idx}
                      className="relative h-16 w-16 overflow-hidden rounded-xl border ml-hairline"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={img.previewUrl}
                        alt="Attached preview"
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setPendingImages((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/75 text-white hover:bg-black"
                        aria-label="Remove image"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={(e) => {
                  const items = Array.from(e.clipboardData?.items ?? []);
                  const imgFiles = items
                    .filter((it) => it.type.startsWith("image/"))
                    .map((it) => it.getAsFile())
                    .filter((f): f is File => Boolean(f));
                  if (imgFiles.length > 0) {
                    attachCoachImageFiles(imgFiles);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendCoach();
                  }
                }}
                placeholder="Check in, paste/attach a photo or book page, or talk with your coach…"
                className="w-full resize-none bg-transparent py-1 text-[0.9375rem] leading-relaxed text-ink-900 placeholder:text-ink-400 focus:outline-none"
              />
              <div className="mt-1 flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => coachImgInputRef.current?.click()}
                    disabled={sending}
                    title="Attach photo or screenshot (or Ctrl+V paste)"
                    className="inline-flex items-center gap-1 rounded-full border ml-hairline bg-parchment-50 px-2.5 py-1 text-[11px] font-semibold text-ink-700 hover:bg-parchment-100"
                  >
                    <ImagePlus size={12} />
                    Photo
                  </button>
                  <button
                    type="button"
                    onClick={toggleCoachMic}
                    disabled={sending}
                    title={micRecording ? "Stop speaking" : "Talk to your Coach"}
                    className={
                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors " +
                      (micRecording
                        ? "border-rose-500 bg-rose-600 text-white animate-pulse"
                        : "ml-hairline bg-parchment-50 text-ink-700 hover:bg-parchment-100")
                    }
                  >
                    {micRecording ? <MicOff size={12} /> : <Mic size={12} />}
                    {micRecording ? "Listening…" : "Talk"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !voiceRepliesOn;
                      setVoiceRepliesOn(next);
                      if (!next) {
                        coachAudioRef.current?.pause();
                        setSpeakingIdx(null);
                      }
                      flash(
                        next
                          ? "🔊 Live Voice Talk ON — Coach will speak replies aloud!"
                          : "🔇 Voice Replies muted",
                      );
                    }}
                    className={
                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors " +
                      (voiceRepliesOn
                        ? "border-oxblood-600/40 bg-oxblood-50 text-oxblood-700"
                        : "ml-hairline bg-parchment-50 text-ink-500 hover:text-ink-800")
                    }
                  >
                    {voiceRepliesOn ? <Volume2 size={12} /> : <VolumeX size={12} />}
                    {voiceRepliesOn ? "Voice ON" : "Voice Off"}
                  </button>
                  <select
                    aria-label="Coach AI model (Web & WhatsApp)"
                    title="Switch Coach AI model for both Web & WhatsApp"
                    disabled={waTierSaving || sending}
                    value={waTierDraft}
                    onChange={(e) => {
                      const v = e.target.value;
                      void handleQuickSwitchCoachModel(
                        v === "smart" || v === "fast" ? v : "flagship",
                      );
                    }}
                    className="rounded-full border ml-hairline bg-parchment-50 px-2.5 py-1 text-[11px] font-semibold text-ink-700 hover:bg-parchment-100 focus:outline-none focus:border-oxblood-600/50 cursor-pointer"
                  >
                    <option value="flagship">💎 Sonnet 5.6</option>
                    <option value="smart">🧭 GPT-6.1 Terra</option>
                    <option value="fast">⚡ Haiku 5.5 (Low Cost)</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={sending || (!input.trim() && pendingImages.length === 0)}
                  aria-label="Send check-in"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-oxblood-600 text-white shadow-sm transition-colors hover:bg-oxblood-700 disabled:opacity-35"
                >
                  <ArrowUp size={16} />
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 2: THINGS-3-STYLE ACTION & EXERCISE CHECKLIST                 */}
      {/* ================================================================= */}
      {tab === "actions" && (
        <section className="space-y-5">
          {/* Sleek Quick-Add Bar */}
          <form
            onSubmit={handleAddManualAction}
            className="ml-card overflow-hidden p-3 space-y-3"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-oxblood-50 text-oxblood-600">
                <Plus size={15} />
              </span>
              <input
                value={newActionBody}
                onFocus={() => setShowActionOptions(true)}
                onChange={(e) => setNewActionBody(e.target.value)}
                placeholder="Add an action item from your reading (press Enter to save)…"
                className="flex-1 bg-transparent text-sm text-ink-900 placeholder:text-ink-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowActionOptions((v) => !v)}
                className="rounded-lg p-1.5 text-ink-400 hover:bg-parchment-100 hover:text-ink-700"
                title="Book, due date & domain options"
              >
                <SlidersHorizontal size={15} />
              </button>
              <Button
                type="submit"
                size="sm"
                variant="primary"
                disabled={!newActionBody.trim()}
              >
                Add
              </Button>
            </div>

            {showActionOptions && (
              <div className="grid grid-cols-1 gap-2.5 border-t ml-hairline pt-3 sm:grid-cols-3">
                <select
                  value={newActionBookId}
                  onChange={(e) => setNewActionBookId(e.target.value)}
                  className="ml-input !py-1.5 !text-xs"
                >
                  <option value="">— Link to book (optional) —</option>
                  {books.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={newActionDue}
                  onChange={(e) => setNewActionDue(e.target.value)}
                  className="ml-input !py-1.5 !text-xs"
                />
                <select
                  value={newActionDomain}
                  onChange={(e) =>
                    setNewActionDomain(e.target.value as LifeDomain | "")
                  }
                  className="ml-input !py-1.5 !text-xs"
                >
                  <option value="">Auto Life Domain</option>
                  {Object.entries(LIFE_DOMAINS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </form>

          {/* Filter Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl bg-parchment-100 p-1">
              {(
                [
                  { id: "open", label: `To Do (${openActionsCount})` },
                  {
                    id: "done",
                    label: `Completed (${actionNotes.length - openActionsCount})`,
                  },
                  { id: "all", label: `All (${actionNotes.length})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setActionFilter(f.id)}
                  className={
                    "rounded-lg px-3 py-1 text-xs font-semibold transition-all " +
                    (actionFilter === f.id
                      ? "bg-surface text-ink-900 shadow-2xs"
                      : "text-ink-500 hover:text-ink-800")
                  }
                >
                  {f.label}
                </button>
              ))}
            </div>

            <select
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value)}
              className="ml-input !w-auto !py-1.5 !text-xs"
            >
              <option value="all">All Life Domains</option>
              {Object.entries(LIFE_DOMAINS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          {/* Checklist Items */}
          {visibleActions.length === 0 ? (
            <div className="ml-card py-12 px-6 text-center space-y-2">
              <CheckSquare size={24} className="mx-auto text-ink-400" />
              <h3 className="font-sans text-base font-bold text-ink-900">
                No {actionFilter === "done" ? "completed" : "open"} actions
              </h3>
              <p className="mx-auto max-w-md text-xs text-ink-500">
                Every Action or Exercise note you save inside any book, Ask Book
                drawer, or Session Check-Out appears right here so reading turns
                into execution.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleActions.map((note) => {
                const book = bookMap.get(note.book_id);
                const dom = note.life_domain ?? book?.life_domains?.[0];
                const isDone = Boolean(note.done);
                return (
                  <div
                    key={note.id}
                    className={
                      "ml-card flex items-start gap-3.5 p-4 transition-opacity " +
                      (isDone ? "opacity-60" : "")
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleNoteDone(note.id, !isDone)}
                      aria-label="Toggle action done"
                      className={
                        "mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border transition-colors " +
                        (isDone
                          ? "border-forest-600 bg-forest-600 text-white"
                          : "border-ink-400 bg-surface hover:border-oxblood-600")
                      }
                    >
                      {isDone && <Check size={11} />}
                    </button>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p
                        className={
                          "text-sm font-medium leading-relaxed " +
                          (isDone
                            ? "line-through text-ink-400"
                            : "text-ink-900")
                        }
                      >
                        {note.body || note.quote}
                      </p>

                      {note.quote && note.body && (
                        <p className="border-l-2 border-oxblood-600/35 pl-2.5 font-display text-xs italic text-ink-500">
                          &ldquo;{note.quote}&rdquo;
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {book && (
                          <Link
                            href={`/book/${book.id}/read${
                              note.anchor?.page
                                ? `?page=${note.anchor.page}`
                                : ""
                            }`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-oxblood-700 hover:underline"
                          >
                            <BookOpen size={12} />
                            {book.title}
                            {note.anchor?.page ? ` · p.${note.anchor.page}` : ""}
                          </Link>
                        )}
                        {dom && (
                          <span className="ml-chip">{domainLabel(dom)}</span>
                        )}
                        <input
                          type="date"
                          aria-label="Target due date"
                          value={note.due_date ?? ""}
                          onChange={(e) =>
                            updateNote(note.id, {
                              due_date: e.target.value || null,
                            })
                          }
                          className="rounded-md border ml-hairline bg-parchment-50 px-2 py-0.5 text-[11px] text-ink-600"
                        />
                        <button
                          type="button"
                          onClick={() => deleteNote(note.id)}
                          aria-label="Delete action"
                          className="ml-auto rounded-lg p-1 text-ink-400 hover:bg-parchment-100 hover:text-red-600"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 3: DAILY SPACED-REPETITION RECALL FLASHCARDS                  */}
      {/* ================================================================= */}
      {tab === "recall" && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="font-sans text-xl font-bold text-ink-900">
                Daily Recall Flashcards
              </h1>
              <p className="text-xs text-ink-500">
                Rotates fresh highlights &amp; reflections from My Library and Chapter Reader Studio.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {hiddenRecallNotes.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowHiddenRecall((v) => !v)}
                >
                  {showHiddenRecall
                    ? "Back to Active Deck"
                    : `Hidden (${hiddenRecallNotes.length})`}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setRecallShuffleSeed((s) => s + 137)}
              >
                <Shuffle size={13} />
                Shuffle Deck
              </Button>
            </div>
          </div>

          {showHiddenRecall ? (
            <div className="space-y-3">
              {hiddenRecallNotes.map((note) => {
                const book = bookMap.get(note.book_id);
                return (
                  <div
                    key={note.id}
                    className="ml-card flex items-start justify-between gap-3 p-4 opacity-80"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="line-clamp-2 font-display text-sm italic text-ink-800">
                        &ldquo;{note.quote || note.body}&rdquo;
                      </p>
                      {book && (
                        <p className="text-xs text-ink-500">{book.title}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleRestoreToRecall(note)}
                      >
                        <RotateCcw size={12} />
                        Restore
                      </Button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteRecallNote(note)}
                        aria-label="Delete note permanently"
                        className="rounded-lg p-1.5 text-ink-400 hover:bg-red-500/10 hover:text-red-600"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : recallDeck.length === 0 ? (
            <div className="ml-card py-14 px-6 text-center space-y-3">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-oxblood-50 text-oxblood-600">
                <Brain size={20} />
              </div>
              <h3 className="font-sans text-base font-bold text-ink-900">
                Your Recall Deck is ready
              </h3>
              <p className="mx-auto max-w-md text-xs leading-relaxed text-ink-500">
                Highlight passages or save insights while reading — Library
                Studio resurfaces them here on a gentle spaced-repetition cycle.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {recallDeck.map((note) => {
                const book = bookMap.get(note.book_id);
                const meta = noteTypeMeta(note.type);
                return (
                  <article
                    key={note.id}
                    className="ml-card flex flex-col justify-between p-5 space-y-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="ml-chip">{meta.label}</span>
                          {note.starred && (
                            <Star
                              size={13}
                              className="fill-amber-400 text-amber-400"
                            />
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <span className="mr-1 text-[11px] text-ink-400">
                            {note.recall_count ?? 0}×
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleHideFromRecall(note)}
                            title="Remove from Daily Recall (keeps note in book)"
                            aria-label="Hide from Daily Recall"
                            className="rounded-lg p-1 text-ink-400 transition-colors hover:bg-parchment-100 hover:text-ink-800"
                          >
                            <EyeOff size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteRecallNote(note)}
                            title="Delete note permanently"
                            aria-label="Delete note"
                            className="rounded-lg p-1 text-ink-400 transition-colors hover:bg-red-500/10 hover:text-red-600"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {(() => {
                        const isExpanded = expandedCoachNoteIds.has(note.id);
                        const qLong = (note.quote?.length ?? 0) > 240;
                        const bLong = (note.body?.length ?? 0) > 240;
                        return (
                          <>
                            {note.quote && (
                              <blockquote
                                className={
                                  "font-display text-lg italic leading-snug text-ink-900 " +
                                  (!isExpanded && qLong ? "line-clamp-4" : "")
                                }
                              >
                                &ldquo;{note.quote}&rdquo;
                              </blockquote>
                            )}

                            {note.body && (
                              <p
                                className={
                                  "whitespace-pre-wrap text-sm leading-relaxed text-ink-700 " +
                                  (!isExpanded && bLong ? "line-clamp-4" : "")
                                }
                              >
                                {note.body}
                              </p>
                            )}

                            {(qLong || bLong) && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedCoachNoteIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(note.id)) next.delete(note.id);
                                    else next.add(note.id);
                                    return next;
                                  })
                                }
                                className="text-xs font-semibold text-oxblood-700 hover:underline"
                              >
                                {isExpanded ? "Show less" : "Show full"}
                              </button>
                            )}
                          </>
                        );
                      })()}

                      {book && (
                        <Link
                          href={`/book/${book.id}/read${
                            note.anchor?.page
                              ? `?page=${note.anchor.page}`
                              : ""
                          }`}
                          className="flex items-center gap-2.5 pt-1"
                        >
                          <div className="h-9 w-6 flex-shrink-0 overflow-hidden rounded bg-parchment-200">
                            <BookCover
                              url={book.cover_url}
                              alt={book.title}
                              title={book.title}
                              authors={book.authors}
                              room={book.rooms?.[0]}
                            />
                          </div>
                          <span className="truncate text-xs font-medium text-oxblood-700 hover:underline">
                            {book.title}
                            {note.anchor?.page
                              ? ` · Page ${note.anchor.page}`
                              : ""}
                          </span>
                        </Link>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t ml-hairline pt-3">
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        onClick={() => void handleMarkRecalled(note)}
                      >
                        <CheckCircle2 size={13} />
                        Got It
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openPromoteToAction(note)}
                      >
                        <Sparkles size={13} />
                        Turn Into Action
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* MODAL 1: EDIT ACTIVE COMMITMENT                                   */}
      {/* ================================================================= */}
      <StudioDialog
        open={commitmentModalOpen}
        onClose={() => setCommitmentModalOpen(false)}
        title="Your Reading Commitment"
        subtitle="A clear, realistic daily promise your Coach helps you protect"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveCommitment} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-ink-700">
              Active Commitment
            </label>
            <textarea
              rows={3}
              value={commitmentDraft}
              onChange={(e) => setCommitmentDraft(e.target.value)}
              placeholder="e.g. Read 25 min in The Chapel at 6:15 AM, plus 35 min in my current business book weeknights."
              className="ml-input mt-1"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink-700">
              Preferred Daily Check-In Time
            </label>
            <input
              type="time"
              value={checkInTimeDraft}
              onChange={(e) => setCheckInTimeDraft(e.target.value)}
              className="ml-input mt-1"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setCommitmentModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Commitment
            </Button>
          </div>
        </form>
      </StudioDialog>

      {/* ================================================================= */}
      {/* MODAL 2: RECENT SESSION CHECK-OUTS                                */}
      {/* ================================================================= */}
      <StudioDialog
        open={checkoutsModalOpen}
        onClose={() => setCheckoutsModalOpen(false)}
        title="Recent Session Check-Outs"
        subtitle="30-second takeaways captured after your reading blocks"
      >
        <ul className="space-y-3">
          {sessionCheckouts.slice(0, 15).map((log) => (
            <li
              key={log.id}
              className="rounded-xl border ml-hairline bg-parchment-50 p-3.5 text-xs space-y-1"
            >
              <div className="flex items-center justify-between text-ink-500">
                <span className="font-semibold text-oxblood-700">
                  {log.date_ymd}
                </span>
                <span>
                  {log.minutes_read ?? 0}m · {log.pages_read ?? 0} pp.
                </span>
              </div>
              <p className="font-sans text-sm font-bold text-ink-900">
                {log.book_title}
              </p>
              {log.takeaway && (
                <p className="italic text-ink-700">&ldquo;{log.takeaway}&rdquo;</p>
              )}
              {log.action_item && (
                <p className="font-medium text-forest-700">
                  → Action: {log.action_item}
                </p>
              )}
            </li>
          ))}
        </ul>
      </StudioDialog>
      {/* ================================================================= */}
      {/* MODAL 3: TURN INSIGHT INTO CONCRETE ACTION                        */}
      {/* ================================================================= */}
      <StudioDialog
        open={promoteNote !== null}
        onClose={() => setPromoteNote(null)}
        title="Turn Highlight Into Action"
        subtitle="Write the concrete real-life step you will actually take from this insight"
        maxWidthClass="max-w-lg"
      >
        {promoteNote && (
          <form onSubmit={handleConfirmPromoteToAction} className="space-y-4">
            <div className="rounded-xl border ml-hairline bg-parchment-50 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">
                Inspired by {bookMap.get(promoteNote.book_id)?.title ?? "Your Note"}
                {promoteNote.anchor?.page ? ` · p.${promoteNote.anchor.page}` : ""}
              </p>
              <blockquote className="mt-1.5 line-clamp-4 border-l-2 border-oxblood-600/40 pl-3 font-display text-sm italic leading-relaxed text-ink-800">
                &ldquo;{promoteNote.quote || promoteNote.body}&rdquo;
              </blockquote>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink-800">
                What concrete action will you take?
              </label>
              <textarea
                autoFocus
                required
                rows={3}
                value={promoteActionText}
                onChange={(e) => setPromoteActionText(e.target.value)}
                placeholder="e.g. Rewrite my offer headline before Friday using a clear guarantee, or spend 15 min praying over this passage tomorrow morning…"
                className="ml-input mt-1.5"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-ink-700">
                  Target Due Date (optional)
                </label>
                <input
                  type="date"
                  value={promoteDueDate}
                  onChange={(e) => setPromoteDueDate(e.target.value)}
                  className="ml-input mt-1"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-700">
                  Life Domain
                </label>
                <select
                  value={promoteDomain}
                  onChange={(e) =>
                    setPromoteDomain(e.target.value as LifeDomain | "")
                  }
                  className="ml-input mt-1"
                >
                  <option value="">Auto from Book</option>
                  {Object.entries(LIFE_DOMAINS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setPromoteNote(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={savingPromote || !promoteActionText.trim()}
              >
                <CheckSquare size={14} />
                {savingPromote ? "Saving…" : "Save Action Item"}
              </Button>
            </div>
          </form>
        )}
      </StudioDialog>
      {/* ================================================================= */}
      {/* MODAL 4: CONNECT 2-WAY WHATSAPP AI COACH (CHAT + VOICE NOTES)     */}
      {/* ================================================================= */}
      <StudioDialog
        open={waModalOpen}
        onClose={() => setWaModalOpen(false)}
        title="WhatsApp AI Accountability Coach"
        subtitle="Chat AND exchange live Voice Notes with your AI Coach right inside WhatsApp — synced live with your books, highlights & Action Board"
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4">
          {/* Live Bridge Status Pill */}
          <div
            className={
              "space-y-1.5 rounded-xl border px-3.5 py-2.5 text-xs " +
              (waStatus?.configured && waStatus?.metaProbe?.ok !== false
                ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-200"
                : "border-amber-500/35 bg-amber-500/12 text-amber-800 dark:text-amber-200")
            }
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">
                {waLoading
                  ? "Checking WhatsApp Cloud Bridge…"
                  : waStatusErr
                    ? `⚠️ ${waStatusErr}`
                    : waStatus?.configured && waStatus?.metaProbe?.ok
                      ? `🟢 Connected (${waStatus.metaProbe.displayPhone || "Meta WhatsApp Cloud API"}) — Ready!`
                      : waStatus?.configured && waStatus?.metaProbe && !waStatus.metaProbe.ok
                        ? `⚠️ Keys found, but Meta rejected token/ID: ${waStatus.metaProbe.error}`
                        : waStatus?.configured
                          ? `🟢 WhatsApp AI Coach Ready${waStatus.coachPhoneDisplay ? ` (${waStatus.coachPhoneDisplay})` : ""}!`
                          : isAdmin
                            ? "🟡 Webhook Ready — Add Free Meta WhatsApp Cloud Keys in Vercel"
                            : "🟡 WhatsApp AI Coach is not activated yet — ask your librarian."}
              </span>
              <button
                type="button"
                onClick={() => void openWhatsAppBridgeModal()}
                disabled={waLoading}
                className="shrink-0 rounded-md border border-current/25 px-2 py-0.5 text-[10px] font-semibold opacity-80 hover:opacity-100"
              >
                ↻ Refresh
              </button>
            </div>
            {isAdmin && waStatus && !waLoading && (
              <div className="space-y-1 text-[10.5px] opacity-90">
                <div className="flex flex-wrap gap-2">
                  <span>{waStatus.hasAccessToken ? "✅" : "❌"} Access Token</span>
                  <span>{waStatus.hasPhoneNumberId ? "✅" : "❌"} Phone ID</span>
                  <span>{waStatus.hasVerifyToken ? "✅" : "❌"} Verify Token</span>
                  {waStatus.metaProbe?.status && (
                    <span>· Meta: <strong>{waStatus.metaProbe.status}</strong></span>
                  )}
                </div>
                {waStatus.lastWebhook?.lastEventKind && (
                  <div className="truncate opacity-80">
                    Last webhook: <strong>{waStatus.lastWebhook.lastEventKind}</strong>
                    {waStatus.lastWebhook.lastSendError
                      ? ` · Send error: ${waStatus.lastWebhook.lastSendError}`
                      : waStatus.lastWebhook.lastAiError
                        ? ` · AI error: ${waStatus.lastWebhook.lastAiError}`
                        : waStatus.lastWebhook.lastSendOk === true
                          ? " · Replied ✅"
                          : ""}
                  </div>
                )}
              </div>
            )}
          </div>

          <form onSubmit={handleSaveWhatsAppPrefs} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-ink-800">
                  Your WhatsApp Number
                </label>
                <input
                  type="tel"
                  value={waPhoneDraft}
                  onChange={(e) => setWaPhoneDraft(e.target.value)}
                  placeholder="e.g. +2348031234567"
                  className="ml-input mt-1"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink-800">
                  How Coach Calls You
                </label>
                <input
                  type="text"
                  value={waNicknameDraft}
                  onChange={(e) => setWaNicknameDraft(e.target.value)}
                  placeholder="e.g. Your first name"
                  className="ml-input mt-1"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink-800">
                Coach AI Brain (Sees Photos + 100% of Your Library)
              </label>
              <select
                value={waTierDraft}
                onChange={(e) => {
                  const v = e.target.value;
                  setWaTierDraft(v === "smart" || v === "fast" ? v : "flagship");
                }}
                className="ml-input mt-1"
              >
                <option value="flagship">💎 Claude Sonnet 5.6 (Smartest Real-Coach EQ + Vision)</option>
                <option value="smart">🧭 GPT-6.1 Terra (Smart, Fast &amp; 2× Lower Cost + Vision)</option>
                <option value="fast">⚡ Claude Haiku 5.5 (Ultra-Fast &amp; ~20× Lower Cost + Vision)</option>
              </select>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-ink-800">
                  Coach Voice (Free Studio Neural)
                </label>
                <select
                  value={waVoiceDraft}
                  onChange={(e) => setWaVoiceDraft(e.target.value)}
                  className="ml-input mt-1"
                >
                  <option value="Andrew">Andrew (Warm Male)</option>
                  <option value="Ava">Ava (Expressive Female)</option>
                  <option value="Brian">Brian (Deep Calm Male)</option>
                  <option value="Emma">Emma (Warm Conversational)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink-800">
                  WhatsApp Voice Note Mode
                </label>
                <select
                  value={waVoiceModeDraft}
                  onChange={(e) =>
                    setWaVoiceModeDraft(
                      e.target.value as "on_voice" | "always" | "text_only",
                    )
                  }
                  className="ml-input mt-1"
                >
                  <option value="on_voice">Voice Note when I send Voice</option>
                  <option value="always">Always Voice Note + Text</option>
                  <option value="text_only">Text Replies Only</option>
                </select>
              </div>
            </div>

            {/* Proactive Coach Nudges (Dot / Muse Mode) */}
            <div className="space-y-3 rounded-xl border border-oxblood-600/25 bg-parchment-50/75 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-ink-900">
                  <Bell size={13} className="text-oxblood-600" />
                  Proactive Coach Nudges (Dot / Muse Mode)
                </div>
                <span
                  className={
                    "rounded-full px-2 py-0.5 text-[10px] font-semibold " +
                    (waLastUserWaMs > 0 && Date.now() - waLastUserWaMs < 23.5 * 3_600_000
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : "bg-amber-500/15 text-amber-800 dark:text-amber-300")
                  }
                >
                  {waLastUserWaMs > 0 && Date.now() - waLastUserWaMs < 23.5 * 3_600_000
                    ? "🟢 24h Free Window Open"
                    : "🟡 >24h · Uses Utility Template"}
                </span>
              </div>

              <p className="text-[11px] leading-relaxed text-ink-600">
                Watches your live reading momentum, 95% books, overdue actions, highlights, and promises from chat — stays silent when nothing matters and follows up only when it has real value.
              </p>

              {/* Mode Selector */}
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: "off", label: "Off", sub: "Reply only" },
                    { id: "gentle", label: "Gentle", sub: "Max 1 / day" },
                    { id: "active", label: "Active", sub: "Up to 3 / day" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setWaNudgeModeDraft(opt.id)}
                    className={
                      "rounded-lg border px-2 py-1.5 text-left transition-colors " +
                      (waNudgeModeDraft === opt.id
                        ? "border-oxblood-600 bg-oxblood-50 text-oxblood-800 dark:bg-oxblood-900/35 dark:text-oxblood-100"
                        : "ml-hairline bg-surface text-ink-600 hover:bg-parchment-100")
                    }
                  >
                    <div className="text-[11px] font-bold">{opt.label}</div>
                    <div className="text-[10px] opacity-75">{opt.sub}</div>
                  </button>
                ))}
              </div>

              {waNudgeModeDraft !== "off" && (
                <div className="space-y-2.5 pt-0.5">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-ink-700">
                        Nudge Intelligence Focus
                      </label>
                      <select
                        value={waNudgeStyleDraft}
                        onChange={(e) =>
                          setWaNudgeStyleDraft(e.target.value as CoachNudgeStyle)
                        }
                        className="ml-input mt-1 !py-1.5 !text-xs"
                      >
                        <option value="smart_mix">Smart Mix (Recommended)</option>
                        <option value="followups_actions">Follow-Ups &amp; Actions Only</option>
                        <option value="reflections_gifts">Reflections &amp; Highlight Gifts</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-ink-700">
                        Quiet Hours (WAT · Never Disturbs)
                      </label>
                      <div className="mt-1 flex items-center gap-1.5">
                        <input
                          type="time"
                          value={waQuietStartDraft}
                          onChange={(e) => setWaQuietStartDraft(e.target.value)}
                          className="ml-input !py-1.5 !text-xs"
                        />
                        <span className="text-[11px] text-ink-400">to</span>
                        <input
                          type="time"
                          value={waQuietEndDraft}
                          onChange={(e) => setWaQuietEndDraft(e.target.value)}
                          className="ml-input !py-1.5 !text-xs"
                        />
                      </div>
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-ink-700">
                    <input
                      type="checkbox"
                      checked={waNudgeVoiceDraft}
                      onChange={(e) => setWaNudgeVoiceDraft(e.target.checked)}
                      className="rounded border-ink-300"
                    />
                    Also attach a short Neural Voice Note when Coach nudges inside 24h window
                  </label>

                  {(waMutedUntilMs > Date.now() || waUnansweredNudges >= 2) && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
                      <span>
                        {waMutedUntilMs > Date.now()
                          ? "🔕 Nudges currently muted."
                          : "⏸️ Auto-paused after 2 unanswered nudges."}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleResumeNudges()}
                        className="font-bold underline hover:opacity-80"
                      >
                        Resume Now
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-ink-500">
                    <span>
                      Today: <strong>{waNudgesToday}</strong>/{waNudgeModeDraft === "active" ? 3 : 1} nudges sent · Ask Coach on WhatsApp to <em>&ldquo;check back at 6:30 PM&rdquo;</em> or <em>&ldquo;pause nudges&rdquo;</em> anytime
                    </span>
                  </div>
                </div>
              )}

              {waPendingFollowUps.length > 0 && (
                <div className="space-y-1 pt-0.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wide text-ink-500">
                    Coach&apos;s Scheduled Check-Ins &amp; Follow-Up Memory ({waPendingFollowUps.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {waPendingFollowUps.map((f) => {
                      const dueLabel = f.due_at_ms
                        ? new Date(f.due_at_ms).toLocaleString([], {
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          })
                        : "";
                      return (
                        <span
                          key={f.id}
                          title={f.context}
                          className={
                            "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium " +
                            (f.user_requested
                              ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200"
                              : "ml-hairline bg-surface text-ink-700")
                          }
                        >
                          {f.user_requested ? "⏰ " : ""}
                          {f.topic}
                          {dueLabel ? (
                            <span className="opacity-70">· {dueLabel}</span>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => void handleDismissFollowUp(f.id)}
                            aria-label={`Dismiss ${f.topic}`}
                            className="ml-0.5 text-ink-400 hover:text-red-600"
                          >
                            <X size={10} />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button type="submit" size="sm" variant="primary" disabled={waSaving}>
                <Check size={13} />
                {waSaving ? "Saving…" : "Save Settings"}
              </Button>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!waStatus?.configured || waTesting !== null}
                  onClick={() => void handleSendSmartNudgeNow()}
                >
                  <Zap size={12} className="text-amber-500" />
                  {waTesting === "nudge" ? "Scanning…" : "Smart Nudge Now"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!waStatus?.configured || waTesting !== null}
                  onClick={() => void handleSendWhatsAppTest(false)}
                >
                  <Send size={12} />
                  {waTesting === "text" ? "Sending…" : "Test Text"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!waStatus?.configured || waTesting !== null}
                  onClick={() => void handleSendWhatsAppTest(true)}
                >
                  <Volume2 size={12} />
                  {waTesting === "voice" ? "Sending…" : "Test Voice"}
                </Button>
              </div>
            </div>
          </form>

          {waTestMsg && (
            <div className="rounded-xl border ml-hairline bg-parchment-50 px-3 py-2 text-xs text-ink-800">
              {waTestMsg}
            </div>
          )}

          {/* Member Quick Start OR Admin Webhook Setup */}
          {!isAdmin ? (
            <div className="space-y-2.5 rounded-xl border ml-hairline bg-parchment-50 p-3.5 text-xs text-ink-700">
              <div className="font-semibold text-ink-900">
                How to chat with your Coach on WhatsApp
              </div>
              <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-ink-600">
                <li>
                  Enter your WhatsApp number above (with country code, e.g.{" "}
                  <code className="font-mono">+234...</code>) and click{" "}
                  <strong>Save WhatsApp Settings</strong>.
                </li>
                <li>
                  Send a text, photo of a book page, or Voice Note to{" "}
                  <strong>{waStatus?.coachPhoneDisplay || "your Library Coach"}</strong> — your Coach stays privately synced to <em>your</em> books, highlights, and Action Board.
                </li>
              </ol>
              {waStatus?.coachWaMeUrl && (
                <a
                  href={waStatus.coachWaMeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-forest-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-forest-800"
                >
                  <MessageCircle size={13} />
                  Open Coach on WhatsApp →
                </a>
              )}
            </div>
          ) : (
            <div className="space-y-2.5 rounded-xl border ml-hairline bg-parchment-50 p-3.5 text-xs text-ink-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-ink-900">
                  Admin · Meta Utility Template (&gt;24h Re-Engagement)
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!waStatus?.configured || waTemplateLoading}
                  onClick={() => void handleSetupUtilityTemplate()}
                >
                  {waTemplateLoading
                    ? "Checking…"
                    : waStatus?.utilityTemplate?.status === "APPROVED"
                      ? "✅ Template Approved"
                      : "Create / Check Template"}
                </Button>
              </div>
              <p className="text-[11px] text-ink-600">
                Template <code className="font-mono">library_coach_followup</code>:{" "}
                <strong>{waStatus?.utilityTemplate?.status || "NOT CHECKED"}</strong>
                {waStatus?.utilityTemplate?.error
                  ? ` (${waStatus.utilityTemplate.error})`
                  : " — unlocks proactive check-ins with [Yes, let's talk] button even after >24h silence."}
              </p>

              <div className="border-t ml-hairline pt-2 font-semibold text-ink-900">
                Admin · Meta WhatsApp Cloud Webhook
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-lg border ml-hairline bg-surface px-2.5 py-1.5 font-mono text-[11px] text-ink-800">
                  {waStatus?.webhookUrl ||
                    "https://my-library-gold.vercel.app/api/whatsapp/webhook"}
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const u =
                      waStatus?.webhookUrl ||
                      "https://my-library-gold.vercel.app/api/whatsapp/webhook";
                    void navigator.clipboard?.writeText(u);
                    flash("Copied Webhook URL!");
                  }}
                >
                  <Copy size={12} />
                  Copy
                </Button>
              </div>
              <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-ink-600">
                <li>
                  Open <strong>developers.facebook.com</strong> → Create App → Business → Add{" "}
                  <strong>WhatsApp</strong> (free test &amp; personal number).
                </li>
                <li>
                  In Vercel Project Settings → Environment Variables, add:{" "}
                  <code className="font-mono">WHATSAPP_ACCESS_TOKEN</code>,{" "}
                  <code className="font-mono">WHATSAPP_PHONE_NUMBER_ID</code>, and a secret{" "}
                  <code className="font-mono">WHATSAPP_VERIFY_TOKEN</code> (e.g. any password you pick).
                </li>
                <li>
                  In Meta WhatsApp → Configuration → Webhook, paste the URL above + your{" "}
                  <code className="font-mono">WHATSAPP_VERIFY_TOKEN</code>, subscribe to{" "}
                  <strong>messages</strong>, and message or send a Voice Note to your Coach!
                </li>
              </ol>
            </div>
          )}

          <div className="flex items-center justify-between border-t ml-hairline pt-2 text-xs">
            <a
              href={whatsappDeepLink(
                waPhoneDraft ||
                  liveUser?.life_profile?.whatsapp_phone ||
                  userDoc?.life_profile?.whatsapp_phone,
                buildWhatsAppCheckInReport(),
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-forest-700 hover:underline"
            >
              Or share today&apos;s check-in summary via WhatsApp →
            </a>
            <Button type="button" size="sm" variant="ghost" onClick={() => setWaModalOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </StudioDialog>
    </main>
  );
}
