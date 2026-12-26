"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  RefreshCw,
  Sparkles,
  Stethoscope,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { StudioDialog } from "@/components/ui/StudioDialog";
import { Button } from "@/components/ui/Button";
import {
  getQuestionsForPillarRecheck,
  LIFE_AREA_PULSE_QUESTIONS,
  POSITIVE_PULSE_CHOICES,
  scoreLifeAreaPulseAnswers,
  scoreSpiritualAnswers,
  selectSpiritualStage2Questions,
  SPIRITUAL_STAGE1_QUESTIONS,
  SYMPTOM_SCALE_CHOICES,
  type LifeAreaPulseQuestion,
  type SpiritualDiagnosticQuestion,
} from "@/lib/growth-diagnostic";
import {
  ROOMS,
  SPIRITUAL_PILLARS,
  SPIRITUAL_SUBCATEGORIES,
  type Room,
  type SpiritualPillar,
} from "@/lib/taxonomy";
import type {
  AssessmentHistoryEntry,
  GrowthAssessmentDoc,
  LifeAreaPulseState,
  SpiritualCheckupState,
} from "@/lib/types";

export type CheckupModalMode =
  | { kind: "spiritual_full" }
  | { kind: "spiritual_recheck"; pillar: SpiritualPillar }
  | { kind: "life_full" }
  | { kind: "life_recheck"; room: Room };

interface GrowthCheckupModalProps {
  mode: CheckupModalMode | null;
  existing: GrowthAssessmentDoc | null;
  onClose: () => void;
  onSaveSpiritual: (
    next: SpiritualCheckupState,
    history: AssessmentHistoryEntry,
  ) => Promise<void>;
  onSaveLife: (
    next: LifeAreaPulseState,
    history: AssessmentHistoryEntry,
  ) => Promise<void>;
  onConsultPrescriber: (scope: "spiritual" | "life") => void;
}

interface CompletedResultSummary {
  scope: "spiritual" | "life";
  isRecheck: boolean;
  focusTitle?: string;
  beforeScore?: number;
  afterScore?: number;
  spiritual?: SpiritualCheckupState;
  life?: LifeAreaPulseState;
}

export function GrowthCheckupModal({
  mode,
  existing,
  onClose,
  onSaveSpiritual,
  onSaveLife,
  onConsultPrescriber,
}: GrowthCheckupModalProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [spiritualAnswers, setSpiritualAnswers] = useState<
    Record<string, string | number>
  >({});
  const [stage2Questions, setStage2Questions] = useState<
    SpiritualDiagnosticQuestion[]
  >([]);
  const [inStage2, setInStage2] = useState(false);

  const [lifeAnswers, setLifeAnswers] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<CompletedResultSummary | null>(null);

  // Reset modal state cleanly whenever `mode` opens
  useEffect(() => {
    if (!mode) return;
    setStepIdx(0);
    setInStage2(false);
    setStage2Questions([]);
    setResult(null);
    setSaving(false);

    if (mode.kind === "spiritual_recheck") {
      // Pre-fill existing answers for OTHER pillars, but clear answers for THIS pillar so the recheck is fresh
      const base = { ...(existing?.spiritual?.answers ?? {}) };
      for (const q of getQuestionsForPillarRecheck(mode.pillar)) {
        delete base[q.id];
      }
      setSpiritualAnswers(base);
    } else if (mode.kind === "spiritual_full") {
      setSpiritualAnswers({});
    } else if (mode.kind === "life_recheck") {
      const base = { ...(existing?.life_areas?.answers ?? {}) };
      for (const q of LIFE_AREA_PULSE_QUESTIONS) {
        if (q.room === mode.room) delete base[q.id];
      }
      setLifeAnswers(base);
    } else if (mode.kind === "life_full") {
      setLifeAnswers({});
    }
  }, [mode, existing]);

  const activeSpiritualList: SpiritualDiagnosticQuestion[] = useMemo(() => {
    if (!mode) return [];
    if (mode.kind === "spiritual_recheck") {
      return getQuestionsForPillarRecheck(mode.pillar);
    }
    if (mode.kind === "spiritual_full") {
      return inStage2
        ? [...SPIRITUAL_STAGE1_QUESTIONS, ...stage2Questions]
        : SPIRITUAL_STAGE1_QUESTIONS;
    }
    return [];
  }, [mode, inStage2, stage2Questions]);

  const activeLifeList: LifeAreaPulseQuestion[] = useMemo(() => {
    if (!mode) return [];
    if (mode.kind === "life_recheck") {
      return LIFE_AREA_PULSE_QUESTIONS.filter((q) => q.room === mode.room);
    }
    if (mode.kind === "life_full") {
      return LIFE_AREA_PULSE_QUESTIONS;
    }
    return [];
  }, [mode]);

  if (!mode) return null;

  const isSpiritual =
    mode.kind === "spiritual_full" || mode.kind === "spiritual_recheck";
  const isRecheck =
    mode.kind === "spiritual_recheck" || mode.kind === "life_recheck";

  const totalSteps = isSpiritual
    ? mode.kind === "spiritual_full" && !inStage2
      ? SPIRITUAL_STAGE1_QUESTIONS.length + 3 // estimated total including Stage 2
      : activeSpiritualList.length
    : activeLifeList.length;

  const currentSpiritualQ = isSpiritual ? activeSpiritualList[stepIdx] : null;
  const currentLifeQ = !isSpiritual ? activeLifeList[stepIdx] : null;

  async function finalizeSpiritual(
    finalAnswers: Record<string, string | number>,
  ) {
    if (!mode) return;
    setSaving(true);
    try {
      const prev = existing?.spiritual ?? null;
      const computed = scoreSpiritualAnswers(finalAnswers, prev);

      let beforeScore: number | undefined;
      let afterScore: number | undefined;
      let focusTitle: string | undefined;

      if (mode.kind === "spiritual_recheck") {
        const pMeta = SPIRITUAL_PILLARS[mode.pillar];
        focusTitle = `P${pMeta.order} · ${pMeta.shortLabel}`;
        beforeScore = prev?.pillar_scores?.[mode.pillar];
        afterScore = computed.pillar_scores[mode.pillar];
      }

      const historyEntry: AssessmentHistoryEntry = {
        at_ms: Date.now(),
        kind: mode.kind === "spiritual_recheck" ? "spiritual_recheck" : "spiritual_full",
        focus_key: mode.kind === "spiritual_recheck" ? mode.pillar : undefined,
        focus_label: focusTitle,
        before_score: beforeScore,
        after_score: afterScore,
      };

      await onSaveSpiritual(computed, historyEntry);
      setResult({
        scope: "spiritual",
        isRecheck: mode.kind === "spiritual_recheck",
        focusTitle,
        beforeScore,
        afterScore,
        spiritual: computed,
      });
    } finally {
      setSaving(false);
    }
  }

  async function finalizeLife(finalAnswers: Record<string, number>) {
    if (!mode) return;
    setSaving(true);
    try {
      const prev = existing?.life_areas ?? null;
      const spScores = Object.values(existing?.spiritual?.pillar_scores ?? {});
      const spAvg =
        spScores.length > 0
          ? spScores.reduce((a, b) => a + (b ?? 0), 0) / spScores.length
          : null;

      const computed = scoreLifeAreaPulseAnswers(finalAnswers, prev, spAvg);

      let beforeScore: number | undefined;
      let afterScore: number | undefined;
      let focusTitle: string | undefined;

      if (mode.kind === "life_recheck") {
        focusTitle = ROOMS[mode.room].label;
        beforeScore = prev?.room_scores?.[mode.room];
        afterScore = computed.room_scores[mode.room];
      }

      const historyEntry: AssessmentHistoryEntry = {
        at_ms: Date.now(),
        kind: mode.kind === "life_recheck" ? "life_recheck" : "life_pulse",
        focus_key: mode.kind === "life_recheck" ? mode.room : undefined,
        focus_label: focusTitle,
        before_score: beforeScore,
        after_score: afterScore,
      };

      await onSaveLife(computed, historyEntry);
      setResult({
        scope: "life",
        isRecheck: mode.kind === "life_recheck",
        focusTitle,
        beforeScore,
        afterScore,
        life: computed,
      });
    } finally {
      setSaving(false);
    }
  }

  function handleAnswerSpiritual(qId: string, val: string | number) {
    const nextAns = { ...spiritualAnswers, [qId]: val };
    setSpiritualAnswers(nextAns);

    // Advance smoothly
    if (mode?.kind === "spiritual_full" && !inStage2) {
      if (stepIdx + 1 < SPIRITUAL_STAGE1_QUESTIONS.length) {
        setStepIdx(stepIdx + 1);
      } else {
        // Transition automatically into Stage 2 targeted sub-shelf drill-down!
        const s2 = selectSpiritualStage2Questions(nextAns);
        if (s2.length > 0) {
          setStage2Questions(s2);
          setInStage2(true);
          setStepIdx(SPIRITUAL_STAGE1_QUESTIONS.length);
        } else {
          void finalizeSpiritual(nextAns);
        }
      }
      return;
    }

    if (stepIdx + 1 < activeSpiritualList.length) {
      setStepIdx(stepIdx + 1);
    } else {
      void finalizeSpiritual(nextAns);
    }
  }

  function handleAnswerLife(qId: string, val: number) {
    const nextAns = { ...lifeAnswers, [qId]: val };
    setLifeAnswers(nextAns);

    if (stepIdx + 1 < activeLifeList.length) {
      setStepIdx(stepIdx + 1);
    } else {
      void finalizeLife(nextAns);
    }
  }

  const dialogTitle =
    mode.kind === "spiritual_recheck"
      ? `30-Sec Re-Check · P${SPIRITUAL_PILLARS[mode.pillar].order} ${SPIRITUAL_PILLARS[mode.pillar].shortLabel}`
      : mode.kind === "spiritual_full"
        ? "Where Do I Need Light? · Spiritual Checkup"
        : mode.kind === "life_recheck"
          ? `Quick Re-Check · ${ROOMS[mode.room].label}`
          : "10-Area Whole-Life Growth Pulse";

  const dialogSub = result
    ? "Your lived-strength radar and targeted book recommendations are updated"
    : isRecheck
      ? "Answer based on your lived reality over the past 1–2 weeks to measure real change"
      : "No 'right' religious answers — honest answers reveal the exact books & practices you need now";

  return (
    <StudioDialog
      open={Boolean(mode)}
      onClose={onClose}
      title={dialogTitle}
      subtitle={dialogSub}
      maxWidthClass="max-w-xl"
    >
      {result ? (
        <div className="space-y-4">
          {/* RE-CHECK BEFORE -> AFTER DELTA CARD */}
          {result.isRecheck && typeof result.afterScore === "number" ? (
            <div className="rounded-2xl border ml-hairline bg-parchment-50 p-4 space-y-2.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">
                Re-Check Update · {result.focusTitle}
              </p>
              {(() => {
                const before = result.beforeScore ?? result.afterScore;
                const delta = result.afterScore - before;
                const improved = delta >= 6;
                const declined = delta <= -6;
                return (
                  <>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-sans text-2xl font-bold text-ink-900">
                        {before}% → {result.afterScore}%
                      </span>
                      <span
                        className={
                          "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold " +
                          (improved
                            ? "bg-forest-50 text-forest-700"
                            : declined
                              ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : "bg-parchment-200 text-ink-700")
                        }
                      >
                        {improved ? (
                          <>
                            <TrendingUp size={13} />+{delta}% · Working!
                          </>
                        ) : declined ? (
                          <>
                            <TrendingDown size={13} />
                            {delta}% · Tender right now
                          </>
                        ) : (
                          <>
                            <RefreshCw size={12} />
                            {delta >= 0 ? `+${delta}%` : `${delta}%`} · Holding steady
                          </>
                        )}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-ink-600">
                      {improved
                        ? "Real growth is happening — what you're reading and practicing is translating into lived strength."
                        : "Reading alone hasn't shifted this area yet. Practice one concrete daily action this week, or ask The Book Prescriber for a sharper angle."}
                    </p>
                  </>
                );
              })()}
            </div>
          ) : null}

          {/* SPIRITUAL TOP PINPOINTED WEAK SPOTS */}
          {result.spiritual && (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-ink-700">
                {result.spiritual.top_weaknesses.length > 0
                  ? "Areas Where You Most Need Light Right Now:"
                  : "All 7 Spiritual Pillars Look Steady & Grounded!"}
              </p>
              {result.spiritual.top_weaknesses.slice(0, 3).map((w, idx) => {
                const p = SPIRITUAL_PILLARS[w.pillar];
                const sub = SPIRITUAL_SUBCATEGORIES[w.subcategory];
                const delta =
                  typeof w.prev_score === "number"
                    ? w.score - w.prev_score
                    : null;
                return (
                  <div
                    key={`${w.pillar}-${w.subcategory}`}
                    className="flex items-start justify-between gap-3 rounded-xl border ml-hairline bg-parchment-50/80 p-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-700 dark:text-amber-300">
                          #{idx + 1} · P{p.order} ({sub.code})
                        </span>
                        <span className="text-xs font-bold text-ink-900">
                          {w.diagnosis_label}
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-500">
                        {w.symptom_echo}
                      </p>
                    </div>
                    <div className="flex-shrink-0 text-right">
                      <span className="font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
                        {w.score}%
                      </span>
                      {delta !== null && delta !== 0 && (
                        <p
                          className={
                            "font-mono text-[10px] font-semibold " +
                            (delta > 0 ? "text-forest-600" : "text-amber-600")
                          }
                        >
                          {delta > 0 ? `+${delta}%` : `${delta}%`}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* LIFE AREA TOP WEAK ROOMS */}
          {result.life && (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-ink-700">
                {result.life.top_weak_rooms.length > 0
                  ? "Life Areas Needing Attention First:"
                  : "All 10 Core Life Areas Look Strong!"}
              </p>
              {result.life.top_weak_rooms.slice(0, 3).map((w, idx) => (
                <div
                  key={w.room}
                  className="flex items-center justify-between gap-3 rounded-xl border ml-hairline bg-parchment-50/80 p-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ink-900">
                      #{idx + 1} · {ROOMS[w.room].label}
                    </p>
                    <p className="text-[11px] text-ink-500">
                      {w.diagnosis_label}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
                    {w.score}%
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t ml-hairline pt-3.5">
            <button
              type="button"
              onClick={() => onConsultPrescriber(result.scope)}
              className="inline-flex items-center gap-1.5 rounded-xl border ml-hairline bg-surface px-3.5 py-2 text-xs font-semibold text-oxblood-700 hover:bg-parchment-100"
            >
              <Stethoscope size={14} />
              Go Deeper with Prescriber →
            </button>

            <Button type="button" variant="primary" onClick={onClose}>
              <Check size={14} />
              View Radar &amp; Matched Books
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Progress Header */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-ink-500">
              <span className="inline-flex items-center gap-1.5 font-semibold text-ink-700">
                {isSpiritual && inStage2 && mode.kind === "spiritual_full" ? (
                  <>
                    <Sparkles size={12} className="text-amber-500" />
                    Stage 2 · Pinpointing Exact Sub-Shelf
                  </>
                ) : isRecheck ? (
                  <>
                    <RefreshCw size={12} className="text-oxblood-600" />
                    Targeted Re-Check
                  </>
                ) : isSpiritual ? (
                  "Stage 1 · Whole-Counsel Scan"
                ) : (
                  `Area ${stepIdx + 1} of ${activeLifeList.length}`
                )}
              </span>
              <span className="font-mono">
                {stepIdx + 1} / {totalSteps}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-parchment-100">
              <div
                className="h-full rounded-full bg-oxblood-600 transition-all duration-200"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(((stepIdx + 1) / Math.max(1, totalSteps)) * 100),
                  )}%`,
                }}
              />
            </div>
          </div>

          {/* QUESTION BODY: SPIRITUAL */}
          {currentSpiritualQ && (
            <div key={currentSpiritualQ.id} className="space-y-3.5 pt-1">
              <p className="font-sans text-[15px] font-semibold leading-relaxed text-ink-900">
                {currentSpiritualQ.prompt}
              </p>

              {currentSpiritualQ.kind === "scenario" &&
              currentSpiritualQ.options ? (
                <div className="space-y-2">
                  {currentSpiritualQ.options.map((opt) => {
                    const selected =
                      spiritualAnswers[currentSpiritualQ.id] === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          handleAnswerSpiritual(currentSpiritualQ.id, opt.id)
                        }
                        className={
                          "flex w-full items-start gap-2.5 rounded-xl border p-3 text-left text-xs leading-relaxed transition-all " +
                          (selected
                            ? "border-oxblood-600 bg-oxblood-50 font-semibold text-ink-900"
                            : "border-ink-500/15 bg-parchment-50/70 text-ink-800 hover:border-oxblood-600/40 hover:bg-parchment-100")
                        }
                      >
                        <span
                          className={
                            "mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border " +
                            (selected
                              ? "border-oxblood-600 bg-oxblood-600 text-white"
                              : "border-ink-400")
                          }
                        >
                          {selected && <Check size={10} />}
                        </span>
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-2">
                  {SYMPTOM_SCALE_CHOICES.map((ch) => {
                    const selected =
                      spiritualAnswers[currentSpiritualQ.id] === ch.value;
                    return (
                      <button
                        key={ch.value}
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          handleAnswerSpiritual(currentSpiritualQ.id, ch.value)
                        }
                        className={
                          "flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs transition-all " +
                          (selected
                            ? "border-oxblood-600 bg-oxblood-50 font-semibold text-ink-900"
                            : "border-ink-500/15 bg-parchment-50/70 text-ink-800 hover:border-oxblood-600/40 hover:bg-parchment-100")
                        }
                      >
                        <span>{ch.label}</span>
                        <ArrowRight
                          size={13}
                          className="text-ink-400 opacity-60"
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* QUESTION BODY: LIFE AREA PULSE */}
          {currentLifeQ && (
            <div key={currentLifeQ.id} className="space-y-3.5 pt-1">
              <span className="inline-flex rounded-md bg-oxblood-50 px-2 py-0.5 text-[11px] font-semibold text-oxblood-700">
                {currentLifeQ.shortArea} · {ROOMS[currentLifeQ.room].label}
              </span>
              <p className="font-sans text-[15px] font-semibold leading-relaxed text-ink-900">
                {currentLifeQ.prompt}
              </p>

              <div className="space-y-2">
                {POSITIVE_PULSE_CHOICES.map((ch) => {
                  const selected = lifeAnswers[currentLifeQ.id] === ch.value;
                  return (
                    <button
                      key={ch.value}
                      type="button"
                      disabled={saving}
                      onClick={() => handleAnswerLife(currentLifeQ.id, ch.value)}
                      className={
                        "flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs transition-all " +
                        (selected
                          ? "border-oxblood-600 bg-oxblood-50 font-semibold text-ink-900"
                          : "border-ink-500/15 bg-parchment-50/70 text-ink-800 hover:border-oxblood-600/40 hover:bg-parchment-100")
                      }
                    >
                      <span>{ch.label}</span>
                      <ArrowRight
                        size={13}
                        className="text-ink-400 opacity-60"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Back / Cancel Footer */}
          <div className="flex items-center justify-between border-t ml-hairline pt-3">
            <button
              type="button"
              disabled={stepIdx === 0 || saving}
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1 text-xs font-medium text-ink-500 hover:text-ink-900 disabled:opacity-35"
            >
              <ArrowLeft size={13} />
              Previous
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-xs font-medium text-ink-400 hover:text-ink-700"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </StudioDialog>
  );
}
