import "server-only";
import * as crypto from "node:crypto";

const GRAPH_VERSION = "v22.0";

/** Verify live Meta Graph API connectivity & phone registration state (never returns secrets). */
export async function probeWhatsAppNumber(): Promise<{
  ok: boolean;
  displayPhone?: string;
  verifiedName?: string;
  nameStatus?: string;
  newDisplayName?: string;
  newNameStatus?: string;
  status?: string;
  accountMode?: string;
  codeVerification?: string;
  webhookConfig?: Record<string, unknown> | null;
  error?: string;
}> {
  const { accessToken, phoneNumberId } = getWhatsAppConfig();
  if (!accessToken || !phoneNumberId) {
    return { ok: false, error: "Missing WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID" };
  }
  try {
    const fields =
      "display_phone_number,verified_name,name_status,new_display_name,new_name_status,status,account_mode,code_verification_status,webhook_configuration";
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}?fields=${fields}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      display_phone_number?: string;
      verified_name?: string;
      name_status?: string;
      new_display_name?: string;
      new_name_status?: string;
      status?: string;
      account_mode?: string;
      code_verification_status?: string;
      webhook_configuration?: Record<string, unknown>;
      error?: { message?: string; code?: number };
    };
    if (!res.ok) {
      return {
        ok: false,
        error: data.error?.message || `Meta Graph HTTP ${res.status}`,
      };
    }
    return {
      ok: true,
      displayPhone: data.display_phone_number,
      verifiedName: data.verified_name,
      nameStatus: data.name_status,
      newDisplayName: data.new_display_name,
      newNameStatus: data.new_name_status,
      status: data.status,
      accountMode: data.account_mode,
      codeVerification: data.code_verification_status,
      webhookConfig: data.webhook_configuration ?? null,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not reach Meta Graph API",
    };
  }
}

/** Discover the WABA ID (from token scopes or Business owned WABAs) and check/fix subscribed_apps! */
export async function inspectWabaSubscription(
  autoSubscribe = false,
  businessIdHint?: string,
): Promise<{
  wabaId?: string;
  appId?: string;
  scopes?: string[];
  subscribedApps?: Array<{ id?: string; name?: string }>;
  isSubscribed?: boolean;
  autoSubscribed?: boolean;
  error?: string;
}> {
  const { accessToken, phoneNumberId } = getWhatsAppConfig();
  if (!accessToken) return { error: "Missing WHATSAPP_ACCESS_TOKEN" };
  try {
    const dbgRes = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/debug_token?input_token=${encodeURIComponent(accessToken)}&access_token=${encodeURIComponent(accessToken)}`,
      { cache: "no-store", signal: AbortSignal.timeout(12_000) },
    );
    const dbg = (await dbgRes.json().catch(() => ({}))) as {
      data?: {
        app_id?: string;
        scopes?: string[];
        granular_scopes?: Array<{ scope?: string; target_ids?: string[] }>;
      };
      error?: { message?: string };
    };
    const appId = dbg.data?.app_id;
    const tokenScopes = dbg.data?.scopes ?? [];
    const granular = dbg.data?.granular_scopes ?? [];
    const wabaScope = granular.find(
      (s) =>
        (s.scope === "whatsapp_business_messaging" ||
          s.scope === "whatsapp_business_management") &&
        Array.isArray(s.target_ids) &&
        s.target_ids.length > 0,
    );
    let wabaId = wabaScope?.target_ids?.[0];

    // Fallback: discover WABA via business_id or /me/businesses -> owned_whatsapp_business_accounts
    if (!wabaId) {
      const bizIds: string[] = [];
      if (businessIdHint && /^\d+$/.test(businessIdHint.trim())) {
        bizIds.push(businessIdHint.trim());
      }
      const bizScope = granular.find(
        (s) =>
          s.scope === "business_management" &&
          Array.isArray(s.target_ids) &&
          s.target_ids.length > 0,
      );
      for (const bid of bizScope?.target_ids ?? []) {
        if (!bizIds.includes(bid)) bizIds.push(bid);
      }
      try {
        const meBiz = await fetch(
          `https://graph.facebook.com/${GRAPH_VERSION}/me/businesses?fields=id`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
            cache: "no-store",
            signal: AbortSignal.timeout(12_000),
          },
        );
        const meData = (await meBiz.json().catch(() => ({}))) as {
          data?: Array<{ id?: string }>;
        };
        for (const b of meData.data ?? []) {
          if (b.id && !bizIds.includes(b.id)) bizIds.push(b.id);
        }
      } catch {}

      for (const bid of bizIds) {
        try {
          const wRes = await fetch(
            `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(bid)}/owned_whatsapp_business_accounts?fields=id,name,phone_numbers{id}`,
            {
              headers: { Authorization: `Bearer ${accessToken}` },
              cache: "no-store",
              signal: AbortSignal.timeout(12_000),
            },
          );
          const wData = (await wRes.json().catch(() => ({}))) as {
            data?: Array<{
              id?: string;
              phone_numbers?: { data?: Array<{ id?: string }> };
            }>;
          };
          for (const w of wData.data ?? []) {
            const pIds = (w.phone_numbers?.data ?? []).map((p) => p.id);
            if (w.id && (!phoneNumberId || pIds.includes(phoneNumberId))) {
              wabaId = w.id;
              break;
            }
          }
          if (!wabaId && wData.data?.[0]?.id) {
            wabaId = wData.data[0].id;
          }
          if (wabaId) break;
        } catch {}
      }
    }

    if (!wabaId) {
      return {
        appId,
        scopes: tokenScopes,
        error: dbg.error?.message || "Could not locate WABA ID (pass businessId)",
      };
    }

    const listApps = async () => {
      const r = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(wabaId!)}/subscribed_apps`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: "no-store",
          signal: AbortSignal.timeout(12_000),
        },
      );
      const j = (await r.json().catch(() => ({}))) as {
        data?: Array<{ whatsapp_business_api_data?: { id?: string; name?: string } }>;
        error?: { message?: string };
      };
      if (!r.ok) return { apps: [] as Array<{ id?: string; name?: string }>, err: j.error?.message };
      return {
        apps: (j.data ?? []).map((x) => ({
          id: x.whatsapp_business_api_data?.id,
          name: x.whatsapp_business_api_data?.name,
        })),
        err: undefined,
      };
    };

    let { apps, err } = await listApps();
    if (err) return { wabaId, appId, scopes: tokenScopes, error: err };

    let isSubscribed = Boolean(
      apps.length > 0 && (!appId || apps.some((a) => a.id === appId)),
    );
    let autoSubscribed = false;

    if (!isSubscribed && autoSubscribe) {
      const subRes = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(wabaId)}/subscribed_apps`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            override_callback_uri: "https://my-library-gold.vercel.app/api/whatsapp/webhook",
            verify_token: getWhatsAppConfig().verifyToken || undefined,
          }),
          signal: AbortSignal.timeout(12_000),
        },
      );
      const subData = (await subRes.json().catch(() => ({}))) as {
        success?: boolean;
        error?: { message?: string };
      };
      if (!subRes.ok || !subData.success) {
        const subRes2 = await fetch(
          `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(wabaId)}/subscribed_apps`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: AbortSignal.timeout(12_000),
          },
        );
        const subData2 = (await subRes2.json().catch(() => ({}))) as {
          success?: boolean;
          error?: { message?: string };
        };
        if (!subRes2.ok || !subData2.success) {
          return {
            wabaId,
            appId,
            scopes: tokenScopes,
            subscribedApps: apps,
            isSubscribed: false,
            error: subData2.error?.message || subData.error?.message || "Subscribe failed",
          };
        }
      }
      autoSubscribed = true;
      const refreshed = await listApps();
      apps = refreshed.apps;
      isSubscribed = apps.length > 0;
    }

    return {
      wabaId,
      appId,
      scopes: tokenScopes,
      subscribedApps: apps,
      isSubscribed,
      autoSubscribed,
    };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "WABA inspect failed",
    };
  }
}

/** Register a verified WhatsApp Cloud API phone number into CONNECTED state (requires 6-digit PIN). */
export async function registerWhatsAppNumber(
  pin = "123456",
): Promise<{ ok: boolean; error?: string }> {
  const { accessToken, phoneNumberId } = getWhatsAppConfig();
  if (!accessToken || !phoneNumberId) {
    return { ok: false, error: "Missing WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID" };
  }
  const cleanPin = String(pin).replace(/[^\d]/g, "").slice(0, 6) || "123456";
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}/register`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          pin: cleanPin,
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      error?: { message?: string };
    };
    if (!res.ok || !data.success) {
      return { ok: false, error: data.error?.message || `Register HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "WhatsApp register request failed",
    };
  }
}

export interface WhatsAppEnvConfig {
  accessToken: string;
  phoneNumberId: string;
  verifyToken: string;
  appSecret: string;
  defaultUid: string;
}

export function getWhatsAppConfig(): WhatsAppEnvConfig {
  return {
    accessToken: (process.env.WHATSAPP_ACCESS_TOKEN || "").trim(),
    phoneNumberId: (process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim(),
    verifyToken: (process.env.WHATSAPP_VERIFY_TOKEN || "").trim(),
    appSecret: (process.env.WHATSAPP_APP_SECRET || "").trim(),
    defaultUid: (process.env.WHATSAPP_DEFAULT_UID || "").trim(),
  };
}

export function isWhatsAppConfigured(): boolean {
  const cfg = getWhatsAppConfig();
  return Boolean(cfg.accessToken && cfg.phoneNumberId);
}

/** Strip spaces, dashes, +, and leading 00 so phone matching works across formats. */
export function normalizePhoneDigits(raw: string | undefined | null): string {
  const digits = String(raw ?? "").replace(/[^\d]/g, "");
  if (digits.startsWith("00") && digits.length > 8) return digits.slice(2);
  return digits;
}

/**
 * Compare two phone strings by normalized digits.
 * Matches exact normalized digits or identical trailing 10 digits (when both have >= 10 digits)
 * so local vs E.164 formats (e.g. 08012345678 vs +2348012345678) resolve consistently.
 */
export function phonesMatch(
  a: string | undefined | null,
  b: string | undefined | null,
): boolean {
  const da = normalizePhoneDigits(a);
  const db = normalizePhoneDigits(b);
  if (da.length < 7 || db.length < 7) return false;
  if (da === db) return true;
  return da.length >= 10 && db.length >= 10 && da.slice(-10) === db.slice(-10);
}

/** Verify Meta X-Hub-Signature-256 HMAC if WHATSAPP_APP_SECRET is set. */
export function verifyMetaSignature(
  rawBody: string,
  signatureHeader: string | null,
): boolean {
  const { appSecret } = getWhatsAppConfig();
  if (!appSecret) return true; // Optional secret when user only sets Access Token + Verify Token
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
  const expected =
    "sha256=" +
    crypto.createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  try {
    return crypto.timingSafeEqual(
      Buffer.from(expected, "utf8"),
      Buffer.from(signatureHeader, "utf8"),
    );
  } catch {
    return false;
  }
}

export async function markWhatsAppMessageRead(messageId: string): Promise<void> {
  const { accessToken, phoneNumberId } = getWhatsAppConfig();
  if (!accessToken || !phoneNumberId || !messageId) return;
  try {
    await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        status: "read",
        message_id: messageId,
      }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {}
}

/** Convert standard Markdown into crisp, phone-friendly native WhatsApp formatting. */
export function formatForWhatsApp(raw: string): string {
  let out = raw.replace(/\r\n/g, "\n").trim();

  // Convert Markdown headings (### Title) -> WhatsApp *Title* on its own line
  out = out.replace(/^#{1,6}\s+(.+)$/gm, (_m, title: string) => `*${title.trim()}*`);

  // Convert Markdown links [Label](url) -> Label (url)
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1 ($2)");

  // Convert **double-asterisk bold** -> WhatsApp native *single-asterisk bold*
  out = out.replace(/\*\*([^*\n]+?)\*\*/g, "*$1*");

  // Convert Markdown list hyphens at line start ("- item") -> crisp WhatsApp bullet "• item"
  out = out.replace(/^\s*[-*]\s+/gm, "• ");

  // Ensure a clean blank line before a list block if directly glued to a text line
  out = out.replace(/([^\n])\n(• |\d+\.\s)/g, "$1\n\n$2");

  // Keep ALL consecutive list bullets tight together (loop so 3+ bullets don't keep double-spaced gaps!)
  while (/(^• [^\n]+)\n{2,}(• )/m.test(out)) {
    out = out.replace(/(^• [^\n]+)\n{2,}(• )/gm, "$1\n$2");
  }

  // Collapse 3+ newlines into clean double-newline paragraph breaks
  out = out.replace(/\n{3,}/g, "\n\n");

  return out.trim().slice(0, 3900);
}

export async function sendWhatsAppText(
  toDigits: string,
  text: string,
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const { accessToken, phoneNumberId } = getWhatsAppConfig();
  if (!accessToken || !phoneNumberId) {
    return {
      ok: false,
      error: "WhatsApp Cloud API is not configured yet (missing WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID).",
    };
  }
  const to = normalizePhoneDigits(toDigits);
  if (to.length < 7) return { ok: false, error: "Invalid WhatsApp recipient phone number." };

  const bodyText = formatForWhatsApp(text);
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to,
          type: "text",
          text: { preview_url: false, body: bodyText },
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      return {
        ok: false,
        error: data.error?.message || `Meta WhatsApp API HTTP ${res.status}`,
      };
    }
    return { ok: true, messageId: data.messages?.[0]?.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "WhatsApp text send failed",
    };
  }
}

/** Upload an MP3 audio buffer to Meta Graph Media API and send it as a playable WhatsApp Voice/Audio message. */
export async function sendWhatsAppAudio(
  toDigits: string,
  mp3Buffer: Buffer,
  filename = "coach-reply.mp3",
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const { accessToken, phoneNumberId } = getWhatsAppConfig();
  if (!accessToken || !phoneNumberId) {
    return { ok: false, error: "WhatsApp Cloud API is not configured yet." };
  }
  const to = normalizePhoneDigits(toDigits);
  if (to.length < 7) return { ok: false, error: "Invalid WhatsApp recipient phone number." };

  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "audio/mpeg");
  const blob = new Blob([new Uint8Array(mp3Buffer)], { type: "audio/mpeg" });
  form.append("file", blob, filename);

  try {
    const upRes = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/media`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form,
        signal: AbortSignal.timeout(20_000),
      },
    );
    const upData = (await upRes.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string };
    };
    if (!upRes.ok || !upData.id) {
      return {
        ok: false,
        error: upData.error?.message || `Media upload failed (HTTP ${upRes.status})`,
      };
    }

    const sendRes = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to,
          type: "audio",
          audio: { id: upData.id },
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    const sendData = (await sendRes.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!sendRes.ok) {
      return {
        ok: false,
        error: sendData.error?.message || `Audio send failed (HTTP ${sendRes.status})`,
      };
    }
    return { ok: true, messageId: sendData.messages?.[0]?.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "WhatsApp audio send failed",
    };
  }
}

/** Download an incoming WhatsApp voice note / audio media binary from Meta Graph API. */
export async function downloadWhatsAppMedia(
  mediaId: string,
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const { accessToken } = getWhatsAppConfig();
  if (!accessToken || !mediaId) return null;

  try {
    const metaRes = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(mediaId)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(12_000),
      },
    );
    if (!metaRes.ok) return null;
    const meta = (await metaRes.json().catch(() => ({}))) as {
      url?: string;
      mime_type?: string;
    };
    if (!meta.url) return null;

    const binRes = await fetch(meta.url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (!binRes.ok) return null;
    const arrBuf = await binRes.arrayBuffer();
    return {
      buffer: Buffer.from(arrBuf),
      mimeType: meta.mime_type || "audio/ogg",
    };
  } catch {
    return null;
  }
}

export const COACH_UTILITY_TEMPLATE_NAME = "library_coach_followup";

/**
 * Send an approved Meta WhatsApp Utility Template (required to re-engage a user
 * cleanly when > 24 hours have passed since their last inbound WhatsApp message).
 */
export async function sendWhatsAppTemplate(opts: {
  toDigits: string;
  templateName?: string;
  languageCode?: string;
  bodyParams: string[];
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const { accessToken, phoneNumberId } = getWhatsAppConfig();
  if (!accessToken || !phoneNumberId) {
    return { ok: false, error: "WhatsApp Cloud API is not configured yet." };
  }
  const to = normalizePhoneDigits(opts.toDigits);
  if (to.length < 7) return { ok: false, error: "Invalid WhatsApp recipient phone number." };

  const cleanParams = opts.bodyParams.map((p) => ({
    type: "text",
    text: String(p || "your reading plan")
      .replace(/[\r\n\t]+/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim()
      .slice(0, 120),
  }));

  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to,
          type: "template",
          template: {
            name: opts.templateName || COACH_UTILITY_TEMPLATE_NAME,
            language: { code: opts.languageCode || "en_US" },
            components: [
              {
                type: "body",
                parameters: cleanParams,
              },
            ],
          },
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      return {
        ok: false,
        error: data.error?.message || `Template send failed (HTTP ${res.status})`,
      };
    }
    return { ok: true, messageId: data.messages?.[0]?.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "WhatsApp template send failed",
    };
  }
}

/**
 * Inspect (and optionally create via Meta Graph API!) the clean Utility Template
 * `library_coach_followup` on the WABA so proactive nudges work even after >24h silence.
 */
export async function ensureCoachUtilityTemplate(
  createIfMissing = false,
  businessIdHint?: string,
): Promise<{
  ok: boolean;
  templateName: string;
  status: "APPROVED" | "PENDING" | "REJECTED" | "MISSING" | "UNKNOWN";
  id?: string;
  created?: boolean;
  error?: string;
}> {
  const { accessToken } = getWhatsAppConfig();
  if (!accessToken) {
    return {
      ok: false,
      templateName: COACH_UTILITY_TEMPLATE_NAME,
      status: "UNKNOWN",
      error: "Missing WHATSAPP_ACCESS_TOKEN",
    };
  }
  const sub = await inspectWabaSubscription(false, businessIdHint);
  const wabaId = sub.wabaId;
  if (!wabaId) {
    return {
      ok: false,
      templateName: COACH_UTILITY_TEMPLATE_NAME,
      status: "UNKNOWN",
      error: sub.error || "Could not determine WABA ID",
    };
  }

  try {
    const listRes = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(wabaId)}/message_templates?name=${encodeURIComponent(COACH_UTILITY_TEMPLATE_NAME)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      },
    );
    const listData = (await listRes.json().catch(() => ({}))) as {
      data?: Array<{ id?: string; name?: string; status?: string; category?: string }>;
      error?: { message?: string };
    };
    if (!listRes.ok) {
      return {
        ok: false,
        templateName: COACH_UTILITY_TEMPLATE_NAME,
        status: "UNKNOWN",
        error: listData.error?.message || `Template list failed (HTTP ${listRes.status})`,
      };
    }

    const existing = (listData.data ?? []).find(
      (t) => t.name === COACH_UTILITY_TEMPLATE_NAME,
    );
    if (existing) {
      const st = String(existing.status || "UNKNOWN").toUpperCase();
      return {
        ok: true,
        templateName: COACH_UTILITY_TEMPLATE_NAME,
        status:
          st === "APPROVED" || st === "PENDING" || st === "REJECTED"
            ? st
            : "UNKNOWN",
        id: existing.id,
        created: false,
      };
    }

    if (!createIfMissing) {
      return {
        ok: true,
        templateName: COACH_UTILITY_TEMPLATE_NAME,
        status: "MISSING",
        created: false,
      };
    }

    // Create a clean, strictly Meta-compliant UTILITY template with Quick-Reply buttons
    const createRes = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(wabaId)}/message_templates`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: COACH_UTILITY_TEMPLATE_NAME,
          language: "en_US",
          category: "UTILITY",
          components: [
            {
              type: "BODY",
              text: "Hi {{1}}, quick reading accountability update: {{2}}. Would you like to check in now?",
              example: {
                body_text: [
                  [
                    "Damilare",
                    "You are near completion on your current book and have an open reading follow-up",
                  ],
                ],
              },
            },
            {
              type: "BUTTONS",
              buttons: [
                { type: "QUICK_REPLY", text: "Yes, let's talk" },
                { type: "QUICK_REPLY", text: "Later today" },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    const createData = (await createRes.json().catch(() => ({}))) as {
      id?: string;
      status?: string;
      error?: { message?: string; error_user_msg?: string };
    };
    if (!createRes.ok) {
      return {
        ok: false,
        templateName: COACH_UTILITY_TEMPLATE_NAME,
        status: "MISSING",
        error:
          createData.error?.error_user_msg ||
          createData.error?.message ||
          `Template creation failed (HTTP ${createRes.status})`,
      };
    }
    const st = String(createData.status || "PENDING").toUpperCase();
    return {
      ok: true,
      templateName: COACH_UTILITY_TEMPLATE_NAME,
      status: st === "APPROVED" ? "APPROVED" : "PENDING",
      id: createData.id,
      created: true,
    };
  } catch (err) {
    return {
      ok: false,
      templateName: COACH_UTILITY_TEMPLATE_NAME,
      status: "UNKNOWN",
      error: err instanceof Error ? err.message : "Template API error",
    };
  }
}
