import "server-only";
import * as crypto from "node:crypto";
import * as tls from "node:tls";
import {
  cleanSpokenTokens,
  normalizeStudioVoice,
} from "./studio-voices";

/**
 * Pure TypeScript / Node.js Microsoft Edge Neural TTS Client (v2 Sec-MS-GEC DRM + IPv4 TLS WebSocket).
 * Zero paid API keys required. Supports all 13 Studio Neural voices with WordBoundary timing.
 */

const BASE_HOST = "speech.platform.bing.com";
const BASE_PATH = "/consumer/speech/synthesize/readaloud/edge/v1";
const TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const CHROMIUM_FULL_VERSION = "143.0.3650.75";
const CHROMIUM_MAJOR_VERSION = "143";
const SEC_MS_GEC_VERSION = `2-${CHROMIUM_FULL_VERSION}`;
const WIN_EPOCH = 11644473600;
const TICKS_PER_SECOND = 10_000_000;
const MP3_BYTES_PER_SEC = 6000; // 48 kbps CBR = 6000 bytes/sec

// ---------------------------------------------------------------------------
// Sec-MS-GEC v2 Token Generator (exact port of edge_tts/drm.py using BigInt)
// ---------------------------------------------------------------------------

const MASK32 = 0xffffffffn;

const SHA256_INITIAL = [
  0x6a09e667n, 0xbb67ae85n, 0x3c6ef372n, 0xa54ff53an,
  0x510e527fn, 0x9b05688cn, 0x1f83d9abn, 0x5be0cd19n,
];
const SHA256_STATE = [
  0xfd9fbea2n, 0x91243ce7n, 0xbe499094n, 0xcd2e1e0an,
  0x6c006f49n, 0x04bd35abn, 0xfeb0a7e4n, 0x03effbd2n,
];
const SHA256_SCHEDULE = [
  0xeb24bf9en, 0x1558691fn, 0xa0c09ee2n, 0x0cfa32ban,
  0xa622ee8cn, 0xd1dd9491n, 0xc0dd25a0n, 0xf9e70ab6n,
  0xf0c31573n, 0x7058ce4en, 0x7188e606n, 0x00e5ab33n,
  0xd258b060n, 0x72766564n,
];
const SHA256_ROUND_CONSTANTS = [
  0x428a2f98n, 0x71374491n, 0xb5c0fbcfn, 0xe9b5dba5n, 0x3956c25bn, 0x59f111f1n, 0x923f82a4n, 0xab1c5ed5n,
  0xd807aa98n, 0x12835b01n, 0x243185ben, 0x550c7dc3n, 0x72be5d74n, 0x80deb1fen, 0x9bdc06a7n, 0xc19bf174n,
  0xe49b69c1n, 0xefbe4786n, 0x0fc19dc6n, 0x240ca1ccn, 0x2de92c6fn, 0x4a7484aan, 0x5cb0a9dcn, 0x76f988dan,
  0x983e5152n, 0xa831c66dn, 0xb00327c8n, 0xbf597fc7n, 0xc6e00bf3n, 0xd5a79147n, 0x06ca6351n, 0x14292967n,
  0x27b70a85n, 0x2e1b2138n, 0x4d2c6dfcn, 0x53380d13n, 0x650a7354n, 0x766a0abbn, 0x81c2c92en, 0x92722c85n,
  0xa2bfe8a1n, 0xa81a664bn, 0xc24b8b70n, 0xc76c51a3n, 0xd192e819n, 0xd6990624n, 0xf40e3585n, 0x106aa070n,
  0x19a4c116n, 0x1e376c08n, 0x2748774cn, 0x34b0bcb5n, 0x391c0cb3n, 0x4ed8aa4an, 0x5b9cca4fn, 0x682e6ff3n,
  0x748f82een, 0x78a5636fn, 0x84c87814n, 0x8cc70208n, 0x90befffan, 0xa4506cebn, 0xbef9a3f7n, 0xc67178f2n,
];
const SHA256_ADJUSTMENT = 0xc9dc06a7n;
const SHA256_BLOCK_CONSTANTS = SHA256_ROUND_CONSTANTS.map((c, idx) =>
  idx === 14 ? SHA256_ADJUSTMENT : c,
);
const SHA256_SIGMA0_ADJUSTMENT = 0x059c0b80n;
const SHA256_SIGMA1_ADJUSTMENT = 0x000b92c0n;

const CS64_COEFFICIENTS: Array<[bigint, bigint]> = [
  [0xe82e91b1n, 0xb32700d0n],
  [0x44de24c6n, 0x88dff51dn],
  [0x3beb65bcn, 0x29514038n],
  [0xc89c5933n, 0xb328cbdfn],
  [0x8d1ec211n, 0xd405b4d5n],
  [0x314ef5d5n, 0x26e55f3cn],
  [0xe92491b1n, 0x607801c6n],
  [0xf0a5b9d5n, 0x82b2c1fbn],
  [0x06064cf3n, 0xfa51a3dan],
  [0xda79fa60n, 0x207cc464n],
  [0xbed20560n, 0x3c3c74f3n],
  [0x89f9c9f8n, 0xd2d14b61n],
  [0x35fa38c6n, 0xbb04a2c1n],
  [0xcb49e3c6n, 0xc5626167n],
];
const CS64_FACTOR = 0x82893933n;
const CS64_ADJUSTMENT0 = 0xf2f90b1an;
const CS64_ADJUSTMENT1 = 0x0b1a0000n;

function rol16(val: bigint): bigint {
  const v = val & MASK32;
  return ((v << 16n) | (v >> 16n)) & MASK32;
}

function rotr32(val: bigint, bits: bigint): bigint {
  const v = val & MASK32;
  return ((v >> bits) | (v << (32n - bits))) & MASK32;
}

function sigma0(v: bigint): bigint {
  return (rotr32(v, 7n) ^ rotr32(v, 18n) ^ ((v & MASK32) >> 3n)) & MASK32;
}

function sigma1(v: bigint): bigint {
  return (rotr32(v, 17n) ^ rotr32(v, 19n) ^ ((v & MASK32) >> 10n)) & MASK32;
}

function sha256Rounds(
  state: bigint[],
  words: bigint[],
  firstRound = 0,
): bigint[] {
  let [a, b, c, d, e, f, g, h] = state;
  const constants =
    firstRound === 14 ? SHA256_BLOCK_CONSTANTS : SHA256_ROUND_CONSTANTS;
  for (let i = firstRound; i < 64; i++) {
    const S1 = rotr32(e, 6n) ^ rotr32(e, 11n) ^ rotr32(e, 25n);
    const ch = g ^ (e & (f ^ g));
    const t1 = (h + S1 + ch + constants[i] + words[i]) & MASK32;
    const S0 = rotr32(a, 2n) ^ rotr32(a, 13n) ^ rotr32(a, 22n);
    const maj = (a & b) | (c & (a | b));
    const t2 = (S0 + maj) & MASK32;
    h = g;
    g = f;
    f = e;
    e = (d + t1) & MASK32;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) & MASK32;
  }
  return [a, b, c, d, e, f, g, h];
}

function expandSha256Schedule(words: bigint[], firstWord = 16): void {
  for (let i = firstWord; i < 64; i++) {
    const s1 = sigma1(words[i - 2]);
    const s0 = sigma0(words[i - 15]);
    words[i] = (s1 + words[i - 7] + s0 + words[i - 16]) & MASK32;
  }
}

function sha256Init(prefix7: Buffer): bigint[] {
  const words: bigint[] = new Array(14).fill(0n);
  const w14 =
    (BigInt(prefix7[0]) << 16n) |
    (BigInt(prefix7[1]) << 8n) |
    BigInt(prefix7[2]);
  const w15 = BigInt(prefix7.readUInt32BE(3));
  words.push(w14, w15);

  for (let index = 16; index < 30; index++) {
    let val = SHA256_SCHEDULE[index - 16];
    if (index - 2 >= 14) {
      val +=
        index === 16
          ? sigma1(words[index - 2]) ^ SHA256_SIGMA1_ADJUSTMENT
          : sigma1(words[index - 2]);
    }
    if (index - 7 >= 14) {
      val += words[index - 7];
    }
    if (index - 15 >= 14) {
      val +=
        index === 29
          ? sigma0(words[index - 15]) ^ SHA256_SIGMA0_ADJUSTMENT
          : sigma0(words[index - 15]);
    }
    words.push(val & MASK32);
  }
  words.push(
    (sigma1(words[28]) +
      words[23] +
      sigma0(words[15]) +
      words[14] +
      SHA256_ADJUSTMENT -
      SHA256_ROUND_CONSTANTS[14] +
      0x100000000n) &
      MASK32,
  );
  expandSha256Schedule(words, 31);
  const working = sha256Rounds(SHA256_STATE, words, 14);
  return SHA256_INITIAL.map((x, idx) => (x + working[idx]) & MASK32);
}

function sha256Digest(data: Buffer): Buffer {
  const length = 57 + data.length;
  const tail = data.subarray(7);
  const padZeroLen = (((55 - length) % 64) + 64) % 64;
  const padded = Buffer.alloc(tail.length + 1 + padZeroLen + 8, 0);
  tail.copy(padded, 0);
  padded[tail.length] = 0x80;
  padded.writeBigUInt64BE(BigInt(length) * 8n, padded.length - 8);

  let state = sha256Init(data.subarray(0, 7));
  for (let offset = 0; offset < padded.length; offset += 64) {
    const words: bigint[] = [];
    for (let j = 0; j < 16; j++) {
      words.push(BigInt(padded.readUInt32BE(offset + j * 4)));
    }
    expandSha256Schedule(words, 16);
    const working = sha256Rounds(state, words, 0);
    state = state.map((x, idx) => (x + working[idx]) & MASK32);
  }
  const out = Buffer.alloc(32);
  for (let i = 0; i < 8; i++) {
    out.writeUInt32BE(Number(state[i]), i * 4);
  }
  return out;
}

function wordsLe4Even(data: Buffer): bigint[] {
  const rem = data.length % 4;
  const padLen = rem === 0 ? 0 : 4 - rem;
  const padded = padLen ? Buffer.concat([data, Buffer.alloc(padLen, 0)]) : data;
  if (padded.length === 0) return [];
  const words: bigint[] = [];
  for (let i = 0; i < padded.length; i += 4) {
    words.push(BigInt(padded.readUInt32LE(i)));
  }
  if (words.length % 2 === 1) words.push(0n);
  return words;
}

function cs64Digest(data: Buffer, digest: Buffer): [bigint, bigint] {
  const keyA = BigInt(digest.readUInt32LE(0)) | 1n;
  const keyB = BigInt(digest.readUInt32LE(4)) | 1n;
  const factors: [bigint, bigint] = [
    (keyA * CS64_FACTOR) & MASK32,
    (keyB * CS64_FACTOR) & MASK32,
  ];
  const terms: bigint[] = CS64_COEFFICIENTS.map(
    ([coeff], idx) => (coeff * factors[idx % 2]) & MASK32,
  );
  const offsets: bigint[] = CS64_COEFFICIENTS.map(([, off]) => off);

  const prefixed = Buffer.concat([Buffer.from([0]), data]);
  const leWords = wordsLe4Even(prefixed);
  for (let index = 0; index < leWords.length; index++) {
    const word = leWords[index];
    let term = word * (index % 2 === 0 ? keyA : keyB);
    let offset =
      rol16(word) * (index % 2 === 0 ? 0xef0569fbn : 0xc31713dbn);
    if (index === 0) {
      term += CS64_ADJUSTMENT0 * factors[0];
      offset += CS64_ADJUSTMENT1;
    }
    terms.push(term & MASK32);
    offsets.push(offset & MASK32);
  }

  let swapAcc = 0n;
  let swapLast = 0n;
  let state = 0n;
  let acc = 0n;

  for (let index = 0; index < terms.length; index += 2) {
    const x = terms[index];
    const y = terms[index + 1];
    let t = rol16((offsets[index] + x) & MASK32);
    let q = (t * 0x76f50f34n) & MASK32;
    swapAcc += (rol16(q) * 0xc3efea97n + q) & MASK32;

    t = rol16((offsets[index + 1] + y) & MASK32);
    q = (t * 0x1881ce3cn) & MASK32;
    swapLast = (rol16(q) * 0x35bd1ec9n + q) & MASK32;
    swapAcc = (swapAcc + swapLast) & MASK32;

    state = (state * keyA + x) & MASK32;
    state = (rol16(state) * 0xcf98b111n) & MASK32;
    state = (rol16(state) * 0x87085b9fn) & MASK32;
    state = (rol16(state) * 0x12ceb96dn) & MASK32;
    state = (rol16(state) * 0x257e1d83n) & MASK32;
    acc += state;

    t = (state * keyB + y) & MASK32;
    t = (rol16(t) * 0xa27416f5n) & MASK32;
    t = (rol16(t) * 0xd38396ffn) & MASK32;
    state = (rol16((rol16(t) * 0x7c932b89n) & MASK32) * 0xbfa49f69n) & MASK32;
    acc = (acc + state) & MASK32;
  }

  return [(swapLast ^ state) & MASK32, (swapAcc ^ acc) & MASK32];
}

let clockSkewSeconds = 0;

export function generateSecMsGecV2(unixTimestampSec?: number): string {
  let ticks =
    unixTimestampSec !== undefined
      ? unixTimestampSec
      : Date.now() / 1000 + clockSkewSeconds;
  ticks += WIN_EPOCH;
  ticks -= ticks % 300;
  const ticks100ns = Math.round(ticks * 1e7);
  const strToHash = Buffer.from(
    `${ticks100ns}${TRUSTED_CLIENT_TOKEN}`,
    "ascii",
  );
  const digest = sha256Digest(strToHash);
  const [cs0, cs1] = cs64Digest(strToHash, digest);
  const csBuf = Buffer.alloc(8);
  csBuf.writeUInt32LE(Number(cs0), 0);
  csBuf.writeUInt32LE(Number(cs1), 4);
  return `${csBuf.toString("hex").toUpperCase()}-${digest.toString("hex").toUpperCase()}`;
}

// ---------------------------------------------------------------------------
// Minimal RFC 6455 TLS WebSocket Client (Custom Headers + IPv4 Support)
// ---------------------------------------------------------------------------

function encodeWsTextFrame(str: string): Buffer {
  const payload = Buffer.from(str, "utf8");
  const maskKey = crypto.randomBytes(4);
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81; // FIN + text
    header[1] = 0x80 | len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  const masked = Buffer.alloc(len);
  for (let i = 0; i < len; i++) {
    masked[i] = payload[i] ^ maskKey[i & 3];
  }
  return Buffer.concat([header, maskKey, masked]);
}

function encodeWsControlFrame(opcode: number, payload: Buffer = Buffer.alloc(0)): Buffer {
  const maskKey = crypto.randomBytes(4);
  const len = Math.min(125, payload.length);
  const header = Buffer.from([0x80 | opcode, 0x80 | len]);
  const masked = Buffer.alloc(len);
  for (let i = 0; i < len; i++) {
    masked[i] = payload[i] ^ maskKey[i & 3];
  }
  return Buffer.concat([header, maskKey, masked]);
}

function xmlEscape(s: string): string {
  return s
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function edgeTimestamp(): string {
  return new Date().toUTCString().replace("GMT", "GMT+0000 (Coordinated Universal Time)");
}

interface RawWordEvent {
  timeSec: number;
  text: string;
}

class EdgeHttpStatusError extends Error {
  status: number;
  serverDate?: string;
  constructor(status: number, serverDate?: string) {
    super(`Edge WebSocket HTTP ${status}`);
    this.status = status;
    this.serverDate = serverDate;
  }
}

function runSingleEdgeStream(opts: {
  spokenText: string;
  edgeVoice: string;
  rateStr: string;
  connectTimeoutMs: number;
  idleTimeoutMs: number;
  maxStreamMs: number;
  minExpectedWords?: number;
}): Promise<{ mp3: Buffer; events: RawWordEvent[] }> {
  return new Promise((resolve, reject) => {
    const connId = crypto.randomUUID().replace(/-/g, "");
    const gec = generateSecMsGecV2();
    const muid = crypto.randomBytes(16).toString("hex").toUpperCase();
    const wsKey = crypto.randomBytes(16).toString("base64");
    const reqPath =
      `${BASE_PATH}?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}` +
      `&ConnectionId=${connId}&Sec-MS-GEC=${gec}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}`;

    let settled = false;
    let turnEndReceived = false;
    const audioChunks: Buffer[] = [];
    const events: RawWordEvent[] = [];

    const socket = tls.connect({
      host: BASE_HOST,
      port: 443,
      servername: BASE_HOST,
      family: 4, // IPv4 hardening matching Chapter Reader Studio
    } as tls.ConnectionOptions);

    let connectTimer: ReturnType<typeof setTimeout> | null = null;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    let maxStreamTimer: ReturnType<typeof setTimeout> | null = null;

    const finish = (err?: Error, res?: { mp3: Buffer; events: RawWordEvent[] }) => {
      if (settled) return;
      settled = true;
      if (connectTimer) clearTimeout(connectTimer);
      if (idleTimer) clearTimeout(idleTimer);
      if (maxStreamTimer) clearTimeout(maxStreamTimer);
      try {
        socket.end(encodeWsControlFrame(0x8));
      } catch {}
      socket.destroy();
      if (err) reject(err);
      else if (res) resolve(res);
    };

    const resetIdleTimer = () => {
      if (settled) return;
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        finish(new Error("Edge TTS stream stalled (idle timeout)"));
      }, opts.idleTimeoutMs);
    };

    // 1. Connect/upgrade timeout: fails fast if TLS/WS handshake stalls
    connectTimer = setTimeout(() => {
      finish(new Error("Edge TTS connection handshake timed out"));
    }, opts.connectTimeoutMs);

    // 2. Absolute safety ceiling: protects against slow-drip sockets without killing healthy streams
    maxStreamTimer = setTimeout(() => {
      finish(new Error("Edge TTS stream exceeded max duration ceiling"));
    }, opts.maxStreamMs);

    socket.on("error", (err) => finish(err));

    socket.on("secureConnect", () => {
      const handshake =
        `GET ${reqPath} HTTP/1.1\r\n` +
        `Host: ${BASE_HOST}\r\n` +
        `Upgrade: websocket\r\n` +
        `Connection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${wsKey}\r\n` +
        `Sec-WebSocket-Version: 13\r\n` +
        `Pragma: no-cache\r\n` +
        `Cache-Control: no-cache\r\n` +
        `Origin: chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold\r\n` +
        `User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_MAJOR_VERSION}.0.0.0 Safari/537.36 Edg/${CHROMIUM_MAJOR_VERSION}.0.0.0\r\n` +
        `Accept-Language: en-US,en;q=0.9\r\n` +
        `Cookie: muid=${muid};\r\n\r\n`;
      socket.write(handshake);
    });

    let upgraded = false;
    let buf = Buffer.alloc(0);
    let fragOpcode = 0;
    let fragParts: Buffer[] = [];

    const handleWsMessage = (opcode: number, data: Buffer) => {
      if (opcode === 0x1) {
        // TEXT frame
        const sepIdx = data.indexOf("\r\n\r\n");
        if (sepIdx < 0) return;
        const headerStr = data.subarray(0, sepIdx).toString("utf8");
        const bodyStr = data.subarray(sepIdx + 4).toString("utf8");
        if (headerStr.includes("Path:audio.metadata")) {
          try {
            const parsed = JSON.parse(bodyStr) as {
              Metadata?: Array<{
                Type?: string;
                Data?: {
                  Offset?: number;
                  Duration?: number;
                  text?: { Text?: string };
                };
              }>;
            };
            for (const m of parsed.Metadata ?? []) {
              if (m.Type === "WordBoundary" && m.Data) {
                events.push({
                  timeSec: (m.Data.Offset ?? 0) / TICKS_PER_SECOND,
                  text: m.Data.text?.Text ?? "",
                });
              }
            }
          } catch {}
        } else if (headerStr.includes("Path:turn.end")) {
          turnEndReceived = true;
          const mp3 = Buffer.concat(audioChunks);
          if (mp3.length === 0) {
            finish(new Error("Edge TTS returned empty audio stream"));
          } else {
            finish(undefined, { mp3, events });
          }
        }
      } else if (opcode === 0x2) {
        // BINARY frame
        if (data.length < 2) return;
        const headerLen = data.readUInt16BE(0);
        if (2 + headerLen > data.length) return;
        const headerStr = data.subarray(2, 2 + headerLen).toString("utf8");
        if (headerStr.includes("Path:audio") && headerStr.includes("audio/mpeg")) {
          const audioSlice = data.subarray(2 + headerLen);
          if (audioSlice.length > 0) {
            audioChunks.push(Buffer.from(audioSlice));
          }
        }
      } else if (opcode === 0x9) {
        // PING -> PONG
        socket.write(encodeWsControlFrame(0xa, data));
      } else if (opcode === 0x8) {
        // CLOSE — guard against mid-sentence truncated streams
        const mp3 = Buffer.concat(audioChunks);
        const minWords = opts.minExpectedWords ?? 0;
        const seemsComplete =
          turnEndReceived ||
          (mp3.length > 0 && (minWords <= 4 || events.length >= Math.floor(minWords * 0.75)));
        if (seemsComplete && mp3.length > 0) finish(undefined, { mp3, events });
        else finish(new Error("Edge TTS WebSocket closed before turn.end"));
      }
    };

    socket.on("data", (chunk: Buffer) => {
      // Activity-reset idle watchdog: actively streaming audio is NEVER killed mid-stream!
      if (upgraded) resetIdleTimer();
      buf = Buffer.concat([buf, chunk]);

      if (!upgraded) {
        const endHdr = buf.indexOf("\r\n\r\n");
        if (endHdr < 0) return;
        const hdrText = buf.subarray(0, endHdr).toString("utf8");
        buf = buf.subarray(endHdr + 4);
        const firstLine = hdrText.split("\r\n")[0] ?? "";
        if (!firstLine.includes("101")) {
          const statusMatch = /HTTP\/\d\.\d\s+(\d+)/.exec(firstLine);
          const dateMatch = /^Date:\s*(.+)$/im.exec(hdrText);
          finish(
            new EdgeHttpStatusError(
              statusMatch ? Number(statusMatch[1]) : 502,
              dateMatch?.[1]?.trim(),
            ),
          );
          return;
        }
        upgraded = true;
        if (connectTimer) {
          clearTimeout(connectTimer);
          connectTimer = null;
        }
        resetIdleTimer();

        // Send speech.config + SSML request
        const ts = edgeTimestamp();
        const configMsg =
          `X-Timestamp:${ts}\r\n` +
          `Content-Type:application/json; charset=utf-8\r\n` +
          `Path:speech.config\r\n\r\n` +
          `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"true"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n`;

        const reqId = crypto.randomUUID().replace(/-/g, "");
        const ssml =
          `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>` +
          `<voice name='${opts.edgeVoice}'>` +
          `<prosody pitch='+0Hz' rate='${opts.rateStr}' volume='+0%'>` +
          `${xmlEscape(opts.spokenText)}` +
          `</prosody></voice></speak>`;

        const ssmlMsg =
          `X-RequestId:${reqId}\r\n` +
          `Content-Type:application/ssml+xml\r\n` +
          `X-Timestamp:${ts}Z\r\n` +
          `Path:ssml\r\n\r\n` +
          `${ssml}`;

        socket.write(encodeWsTextFrame(configMsg));
        socket.write(encodeWsTextFrame(ssmlMsg));
      }

      // Parse WebSocket frames
      while (buf.length >= 2) {
        const b0 = buf[0];
        const b1 = buf[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (buf.length < 4) return;
          payloadLen = buf.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (buf.length < 10) return;
          payloadLen = Number(buf.readBigUInt64BE(2));
          offset = 10;
        }

        const maskBytes = masked ? 4 : 0;
        if (buf.length < offset + maskBytes + payloadLen) return;

        let frameData = buf.subarray(
          offset + maskBytes,
          offset + maskBytes + payloadLen,
        );
        if (masked) {
          const mKey = buf.subarray(offset, offset + 4);
          const unmasked = Buffer.alloc(payloadLen);
          for (let i = 0; i < payloadLen; i++) {
            unmasked[i] = frameData[i] ^ mKey[i & 3];
          }
          frameData = unmasked;
        } else {
          frameData = Buffer.from(frameData);
        }

        buf = buf.subarray(offset + maskBytes + payloadLen);

        if (opcode >= 0x8) {
          handleWsMessage(opcode, frameData);
        } else if (fin && fragParts.length === 0) {
          handleWsMessage(opcode, frameData);
        } else {
          if (opcode !== 0) fragOpcode = opcode;
          fragParts.push(frameData);
          if (fin) {
            const full = Buffer.concat(fragParts);
            fragParts = [];
            handleWsMessage(fragOpcode, full);
          }
        }
      }
    });

    socket.on("end", () => {
      if (!settled) {
        const mp3 = Buffer.concat(audioChunks);
        const minWords = opts.minExpectedWords ?? 0;
        const seemsComplete =
          turnEndReceived ||
          (mp3.length > 0 && (minWords <= 4 || events.length >= Math.floor(minWords * 0.75)));
        if (seemsComplete && mp3.length > 0) finish(undefined, { mp3, events });
        else finish(new Error("Edge TTS socket ended prematurely"));
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Word Alignment & Public Synthesis Interface
// ---------------------------------------------------------------------------

function alignWordStarts(
  displayWords: string[],
  rawEvents: RawWordEvent[],
  duration: number,
): number[] {
  const n = displayWords.length;
  if (n === 0) return [];
  if (rawEvents.length === 0) {
    const step = Math.max(0.05, duration / Math.max(1, n));
    return displayWords.map((_, i) => Number((i * step).toFixed(3)));
  }

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const starts: Array<number | null> = new Array(n).fill(null);
  let evIdx = 0;

  for (let ti = 0; ti < n; ti++) {
    const tn = norm(displayWords[ti]);
    if (!tn) continue;
    let found = -1;
    for (let k = evIdx; k < Math.min(rawEvents.length, evIdx + 6); k++) {
      const en = norm(rawEvents[k].text);
      if (en && (en === tn || en.includes(tn) || tn.includes(en))) {
        found = k;
        break;
      }
    }
    if (found >= 0) {
      starts[ti] = rawEvents[found].timeSec;
      evIdx = found + 1;
    } else if (evIdx < rawEvents.length) {
      starts[ti] = rawEvents[evIdx].timeSec;
      evIdx++;
    }
  }

  let lastT = 0;
  for (let i = 0; i < n; i++) {
    if (starts[i] === null) {
      let nextKnown = -1;
      for (let j = i + 1; j < n; j++) {
        if (starts[j] !== null) {
          nextKnown = j;
          break;
        }
      }
      if (nextKnown >= 0) {
        const frac = 1 / (nextKnown - i + 1);
        starts[i] = lastT + ((starts[nextKnown] as number) - lastT) * frac;
      } else {
        const rem = Math.max(1, n - i);
        starts[i] = lastT + Math.max(0.03, (duration - lastT) / rem);
      }
    }
    lastT = Math.max(lastT, starts[i] as number);
    starts[i] = Number(lastT.toFixed(3));
  }
  return starts as number[];
}

export interface StudioSynthesisResult {
  mp3: Buffer;
  duration: number;
  words: string[];
  wordStarts: number[];
  voiceId: string;
  speed: number;
}

// Hot server-side LRU cache (~32 MB cap) so repeated phrases/previews return in <2ms
const SERVER_TTS_CACHE = new Map<
  string,
  { mp3: Buffer; duration: number; words: string[]; wordStarts: number[] }
>();
const MAX_CACHE_ENTRIES = 240;

export async function synthesizeStudioNeural(opts: {
  text: string;
  voiceId?: string | null;
  speed?: number;
  maxAttempts?: number;
  timeoutMs?: number;
  connectTimeoutMs?: number;
  idleTimeoutMs?: number;
  maxStreamMs?: number;
  totalBudgetMs?: number;
}): Promise<StudioSynthesisResult> {
  const voiceInfo = normalizeStudioVoice(opts.voiceId);
  const speed = Math.max(0.5, Math.min(2.25, Number(opts.speed || 1.0)));
  const pct = Math.max(-50, Math.min(100, Math.round((speed - 1.0) * 100)));
  const rateStr = `${pct >= 0 ? "+" : ""}${pct}%`;

  const { displayWords, spokenText } = cleanSpokenTokens(opts.text);
  if (!spokenText || displayWords.length === 0) {
    throw new Error("No speakable text in passage");
  }

  const cacheKey = crypto
    .createHash("sha256")
    .update(`v1|${voiceInfo.id}|${rateStr}|${spokenText}`)
    .digest("hex")
    .slice(0, 28);

  const cached = SERVER_TTS_CACHE.get(cacheKey);
  if (cached) {
    // Refresh LRU order on cache hit
    SERVER_TTS_CACHE.delete(cacheKey);
    SERVER_TTS_CACHE.set(cacheKey, cached);
    return {
      ...cached,
      voiceId: voiceInfo.id,
      speed,
    };
  }

  // STRICT SPEAKER IDENTITY LOCK: NEVER substitute a different speaker or Multilingual variant
  // (AndrewMultilingual has a noticeably different timbre/cadence than AndrewNeural).
  const attempts = Math.max(1, Math.min(5, Number(opts.maxAttempts || 3)));
  const startedAt = Date.now();
  const budgetMs = opts.totalBudgetMs ?? 21_000;
  const baseConnectMs = opts.connectTimeoutMs ?? opts.timeoutMs ?? 6_500;
  const baseIdleMs = opts.idleTimeoutMs ?? opts.timeoutMs ?? 6_000;
  const baseMaxStreamMs = opts.maxStreamMs ?? Math.max(18_000, opts.timeoutMs ?? 18_000);
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const remainingMs = budgetMs - (Date.now() - startedAt);
    if (attempt > 0 && remainingMs < 2_500) break;
    const connectTimeoutMs = Math.max(2_500, Math.min(baseConnectMs, remainingMs));
    const idleTimeoutMs = Math.max(2_500, Math.min(baseIdleMs, remainingMs));
    const maxStreamMs = Math.max(3_500, Math.min(baseMaxStreamMs, remainingMs));
    const tryEdgeVoice = voiceInfo.edgeVoice;
    try {
      const { mp3, events } = await runSingleEdgeStream({
        spokenText,
        edgeVoice: tryEdgeVoice,
        rateStr,
        connectTimeoutMs,
        idleTimeoutMs,
        maxStreamMs,
        minExpectedWords: displayWords.length,
      });
      const estBytesDur = mp3.length / MP3_BYTES_PER_SEC;
      const lastEvDur =
        events.length > 0 ? events[events.length - 1].timeSec + 0.42 : 0;
      const duration = Number(Math.max(0.25, estBytesDur, lastEvDur).toFixed(3));
      const wordStarts = alignWordStarts(displayWords, events, duration);

      const entry = { mp3, duration, words: displayWords, wordStarts };
      if (tryEdgeVoice === voiceInfo.edgeVoice) {
        SERVER_TTS_CACHE.set(cacheKey, entry);
        if (SERVER_TTS_CACHE.size > MAX_CACHE_ENTRIES) {
          const oldest = SERVER_TTS_CACHE.keys().next().value;
          if (oldest) SERVER_TTS_CACHE.delete(oldest);
        }
      }

      return {
        ...entry,
        voiceId: voiceInfo.id,
        speed,
      };
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (err instanceof EdgeHttpStatusError && err.status === 403 && err.serverDate) {
        const parsedMs = Date.parse(err.serverDate);
        if (!Number.isNaN(parsedMs)) {
          clockSkewSeconds = parsedMs / 1000 - Date.now() / 1000;
        }
      }
      // Only sleep between retries — never waste time sleeping after the final failed attempt
      if (attempt < attempts - 1) {
        const left = budgetMs - (Date.now() - startedAt);
        const backoff = Math.min(
          260 + attempt * 380 + Math.floor(Math.random() * 180),
          Math.max(0, left - 1_500),
        );
        if (backoff > 0) {
          await new Promise((r) => setTimeout(r, backoff));
        }
      }
    }
  }

  throw new Error(
    `Studio Neural synthesis failed for ${voiceInfo.id}: ${lastErr?.message ?? "unknown error"}`,
  );
}
