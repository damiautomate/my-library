import * as crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { executeUserNudge, type NudgeRunResult } from "@/lib/ai/coach-nudge";
import { verifyDesktopSyncRequest } from "@/lib/desktop-sync-auth";
import { verifyRequestUser } from "@/lib/server-auth";
import { getWhatsAppConfig, isWhatsAppConfigured } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

function safeEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

let cachedRelayHash: { hash: string; at: number } | null = null;
const RELAY_HASH_TTL_MS = 10 * 60 * 1000;

async function hasValidRelayToken(rawToken: string): Promise<boolean> {
  const clean = rawToken.trim();
  if (clean.length < 8) return false;
  const providedHash = crypto.createHash("sha256").update(clean, "utf8").digest("hex");
  if (!cachedRelayHash || Date.now() - cachedRelayHash.at > RELAY_HASH_TTL_MS) {
    try {
      const snap = await adminDb.doc("settings/desktop_sync").get();
      const h = String(snap.data()?.nudge_relay_token_hash || "").trim();
      cachedRelayHash = { hash: h, at: Date.now() };
    } catch {
      return false;
    }
  }
  return Boolean(cachedRelayHash.hash && safeEqual(providedHash, cachedRelayHash.hash));
}

function hasValidCronSecret(req: NextRequest): boolean {
  const provided = (
    req.headers.get("x-cron-secret") ||
    req.nextUrl.searchParams.get("secret") ||
    ""
  ).trim();
  if (!provided) return false;
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  const verifyToken = getWhatsAppConfig().verifyToken;
  return safeEqual(provided, cronSecret) || safeEqual(provided, verifyToken);
}

async function runSweep(opts: { dryRun?: boolean }): Promise<NextResponse> {
  // Scan accountability_threads (both proactive-opted-in members AND anyone with an explicit user-scheduled check-in due!)
  let snap;
  try {
    snap = await adminDb
      .collection("accountability_threads")
      .limit(120)
      .get();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[nudge-tick] Firestore scan failed:", msg);
    return NextResponse.json(
      { ok: false, error: `Sweep failed: ${msg}` },
      { status: 503 },
    );
  }

  const now = Date.now();
  const eligibleDocs = snap.docs.filter((docSnap) => {
    const d = docSnap.data() ?? {};
    const mode = String(d.nudge_mode || "off");
    if (mode === "gentle" || mode === "active") return true;
    const fups = Array.isArray(d.pending_followups)
      ? (d.pending_followups as Array<Record<string, unknown>>)
      : [];
    return fups.some(
      (f) =>
        f &&
        f.status === "pending" &&
        Boolean(f.user_requested) &&
        Number(f.due_at_ms || 0) <= now + 45_000,
    );
  });

  const results: NudgeRunResult[] = [];
  let sentCount = 0;
  let skippedCount = 0;

  for (const docSnap of eligibleDocs) {
    const data = docSnap.data() ?? {};
    const uid = String(data.user_id || docSnap.id.replace(/_coach$/, "")).trim();
    if (!uid) continue;
    try {
      const r = await executeUserNudge(uid, { dryRun: opts.dryRun });
      results.push(r);
      if (r.sent) sentCount++;
      else skippedCount++;
    } catch (err) {
      skippedCount++;
      results.push({
        ok: false,
        uid,
        sent: false,
        deliveryMode: "none",
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return NextResponse.json(
    {
      ok: true,
      mode: "sweep",
      dryRun: Boolean(opts.dryRun),
      scanned: eligibleDocs.length,
      sent: sentCount,
      skipped: skippedCount,
      results: results.map((r) => ({
        uidLast4: r.uid.slice(-4),
        sent: r.sent,
        deliveryMode: r.deliveryMode,
        skippedReason: r.skippedReason,
        signalKind: r.signal?.kind ?? null,
        signalScore: r.signal?.score ?? null,
        within24hWindow: r.within24hWindow,
        templateStatus: r.templateStatus,
        error: r.error,
      })),
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}

/**
 * Automated Heartbeat & On-Demand Proactive Nudge Trigger.
 * - Cron / GitHub Actions: `x-cron-secret` (CRON_SECRET or WHATSAPP_VERIFY_TOKEN) -> sweeps all opted-in members
 * - Render US Backup Relay: `X-Sync-Token` -> sweeps opted-in members (or single-user test with { singleUser/forceNow })
 * - Authenticated Member: `Authorization: Bearer <token>` -> runs for caller only (used by "Smart Nudge Now" button)
 */
export async function POST(req: NextRequest) {
  if (!isWhatsAppConfigured()) {
    return NextResponse.json(
      { ok: false, error: "WhatsApp Cloud API is not configured." },
      { status: 503 },
    );
  }

  let body: {
    forceNow?: boolean;
    dryRun?: boolean;
    singleUser?: boolean;
    sweep?: boolean;
  } = {};
  try {
    const txt = await req.text();
    if (txt.trim()) {
      const parsed = JSON.parse(txt);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
      }
      body = parsed as typeof body;
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Path 1: Automated Cron Secret (GitHub Actions / External Scheduler)
  if (hasValidCronSecret(req)) {
    return runSweep({ dryRun: Boolean(body.dryRun) });
  }

  // Path 2: Desktop / Render Sync Token (60-sec Render heartbeat OR admin verification)
  const syncHeader = (req.headers.get("x-sync-token") || "").trim();
  if (syncHeader) {
    try {
      if (await hasValidRelayToken(syncHeader)) {
        return runSweep({ dryRun: Boolean(body.dryRun) });
      }
      const syncAuth = await verifyDesktopSyncRequest(req);
      if (syncAuth instanceof NextResponse) return syncAuth;
      if (body.singleUser || body.forceNow) {
        const result = await executeUserNudge(syncAuth.ownerUid, {
          forceNow: Boolean(body.forceNow),
          dryRun: Boolean(body.dryRun),
        });
        return NextResponse.json(
          { ok: result.ok, mode: "single", result },
          { status: result.ok ? 200 : 502, headers: { "Cache-Control": "no-store" } },
        );
      }
      return runSweep({ dryRun: Boolean(body.dryRun) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[nudge-tick] sync-token request failed:", msg);
      return NextResponse.json({ ok: false, error: msg }, { status: 500 });
    }
  }

  // Path 3: Authenticated Member (Web UI "Smart Nudge Now" / Preview)
  try {
    const caller = await verifyRequestUser(req);
    if (caller instanceof NextResponse) return caller;

    const result = await executeUserNudge(caller.uid, {
      forceNow: Boolean(body.forceNow),
      dryRun: Boolean(body.dryRun),
    });
    return NextResponse.json(
      { ok: result.ok, mode: "single", result },
      { status: result.ok ? 200 : 502, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[nudge-tick] member request failed:", msg);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

/** GET trigger for external cron runners (e.g. cron-job.org) with `x-cron-secret`, `?secret=`, or `X-Sync-Token` / `?token=`. */
export async function GET(req: NextRequest) {
  if (!isWhatsAppConfigured()) {
    return NextResponse.json(
      { ok: false, error: "WhatsApp Cloud API is not configured." },
      { status: 503 },
    );
  }
  const dryRun = req.nextUrl.searchParams.get("dryRun") === "1";
  if (hasValidCronSecret(req)) {
    return runSweep({ dryRun });
  }
  const qTok = (req.nextUrl.searchParams.get("token") || "").trim();
  const tokHeader = (req.headers.get("x-sync-token") || qTok).trim();
  if (tokHeader) {
    if (await hasValidRelayToken(tokHeader)) {
      return runSweep({ dryRun });
    }
    const authReq = qTok
      ? new NextRequest(req.url, { headers: { "x-sync-token": qTok } })
      : req;
    const syncAuth = await verifyDesktopSyncRequest(authReq);
    if (!(syncAuth instanceof NextResponse)) {
      return runSweep({ dryRun });
    }
  }
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}
