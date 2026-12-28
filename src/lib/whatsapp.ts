import "server-only";
import * as crypto from "node:crypto";

const GRAPH_VERSION = "v22.0";

/** Verify live Meta Graph API connectivity & phone registration state (never returns secrets). */
export async function probeWhatsAppNumber(): Promise<{
  ok: boolean;
  displayPhone?: string;
  verifiedName?: string;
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
      "display_phone_number,verified_name,status,account_mode,code_verification_status,webhook_configuration";
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}?fields=${fields}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      display_phone_number?: string;
      verified_name?: string;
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

/** Discover the WABA ID from the token's granular scopes and check/fix subscribed_apps! */
export async function inspectWabaSubscription(autoSubscribe = false): Promise<{
  wabaId?: string;
  appId?: string;
  subscribedApps?: Array<{ id?: string; name?: string }>;
  isSubscribed?: boolean;
  autoSubscribed?: boolean;
  error?: string;
}> {
  const { accessToken } = getWhatsAppConfig();
  if (!accessToken) return { error: "Missing WHATSAPP_ACCESS_TOKEN" };
  try {
    const dbgRes = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/debug_token?input_token=${encodeURIComponent(accessToken)}&access_token=${encodeURIComponent(accessToken)}`,
      { cache: "no-store" },
    );
    const dbg = (await dbgRes.json().catch(() => ({}))) as {
      data?: {
        app_id?: string;
        granular_scopes?: Array<{ scope?: string; target_ids?: string[] }>;
      };
      error?: { message?: string };
    };
    const appId = dbg.data?.app_id;
    const scopes = dbg.data?.granular_scopes ?? [];
    const wabaScope = scopes.find(
      (s) =>
        (s.scope === "whatsapp_business_messaging" ||
          s.scope === "whatsapp_business_management") &&
        Array.isArray(s.target_ids) &&
        s.target_ids.length > 0,
    );
    const wabaId = wabaScope?.target_ids?.[0];
    if (!wabaId) {
      return {
        appId,
        error: dbg.error?.message || "Could not locate WABA ID from token scopes",
      };
    }

    const listApps = async () => {
      const r = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(wabaId)}/subscribed_apps`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: "no-store",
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
    if (err) return { wabaId, appId, error: err };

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
        },
      );
      const subData = (await subRes.json().catch(() => ({}))) as {
        success?: boolean;
        error?: { message?: string };
      };
      if (!subRes.ok || !subData.success) {
        // Fallback: standard subscribe without override_callback_uri
        const subRes2 = await fetch(
          `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(wabaId)}/subscribed_apps`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${accessToken}` },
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
    });
  } catch {}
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

  const bodyText = text.trim().slice(0, 3900);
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

  const upRes = await fetch(
    `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/media`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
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
}

/** Download an incoming WhatsApp voice note / audio media binary from Meta Graph API. */
export async function downloadWhatsAppMedia(
  mediaId: string,
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const { accessToken } = getWhatsAppConfig();
  if (!accessToken || !mediaId) return null;

  const metaRes = await fetch(
    `https://graph.facebook.com/${GRAPH_VERSION}/${mediaId}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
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
  });
  if (!binRes.ok) return null;
  const arrBuf = await binRes.arrayBuffer();
  return {
    buffer: Buffer.from(arrBuf),
    mimeType: meta.mime_type || "audio/ogg",
  };
}
