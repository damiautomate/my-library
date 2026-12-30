import "server-only";
import { isTrustedCloudinaryUrl } from "@/lib/server-auth";

export interface ChunkedFilePart {
  url: string;
  size: number;
  publicId?: string;
}

export interface ChunkedFileManifest {
  type: "ml-chunked-v1";
  totalSize: number;
  contentType?: string;
  chunks: ChunkedFilePart[];
}

const MAX_MANIFEST_CHUNKS = 100;
const MAX_MANIFEST_TOTAL_BYTES = 250 * 1024 * 1024;

export function isChunkedManifestUrl(url?: string | null): boolean {
  if (!url) return false;
  const clean = url.split("?")[0].toLowerCase();
  return clean.endsWith(".mlchunk.json") || clean.includes("mlchunk");
}

const MANIFEST_CACHE = new Map<string, { at: number; data: ChunkedFileManifest }>();
const MANIFEST_TTL_MS = 30 * 60 * 1000;

export async function fetchChunkedManifest(url: string): Promise<ChunkedFileManifest> {
  if (!isTrustedCloudinaryUrl(url)) {
    throw new Error("Untrusted chunked file manifest URL");
  }
  const hit = MANIFEST_CACHE.get(url);
  if (hit && Date.now() - hit.at < MANIFEST_TTL_MS) {
    return hit.data;
  }
  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`Could not fetch chunk manifest (HTTP ${res.status})`);
  }
  const parsed = (await res.json()) as ChunkedFileManifest;
  if (
    !parsed ||
    parsed.type !== "ml-chunked-v1" ||
    !Array.isArray(parsed.chunks) ||
    parsed.chunks.length === 0 ||
    parsed.chunks.length > MAX_MANIFEST_CHUNKS ||
    !Number.isFinite(parsed.totalSize) ||
    parsed.totalSize <= 0 ||
    parsed.totalSize > MAX_MANIFEST_TOTAL_BYTES
  ) {
    throw new Error("Invalid chunked file manifest");
  }
  let declaredSum = 0;
  for (const part of parsed.chunks) {
    if (
      !part ||
      typeof part.url !== "string" ||
      !isTrustedCloudinaryUrl(part.url) ||
      typeof part.size !== "number" ||
      !Number.isFinite(part.size) ||
      part.size <= 0
    ) {
      throw new Error("Invalid or untrusted chunk part in manifest");
    }
    declaredSum += part.size;
  }
  if (declaredSum <= 0 || declaredSum > MAX_MANIFEST_TOTAL_BYTES) {
    throw new Error("Chunk manifest total size out of bounds");
  }
  MANIFEST_CACHE.set(url, { at: Date.now(), data: parsed });
  return parsed;
}

/**
 * Fetch full binary bytes of either a normal file URL OR a `.mlchunk.json` chunked file.
 * Used by server-side PDF extraction (AI Fill, EPUB conversion, metadata extraction).
 */
export async function fetchBookBytes(
  fileUrl: string,
  maxBytes = 150 * 1024 * 1024,
): Promise<Uint8Array> {
  if (!isTrustedCloudinaryUrl(fileUrl)) {
    throw new Error("Untrusted book file URL");
  }
  if (!isChunkedManifestUrl(fileUrl)) {
    const res = await fetch(fileUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`Fetch failed: HTTP ${res.status}`);
    const cl = Number(res.headers.get("content-length") ?? 0);
    if (Number.isFinite(cl) && cl > maxBytes) {
      throw new Error(
        `File (${Math.round(cl / (1024 * 1024))} MB) exceeds server extraction ceiling`,
      );
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > maxBytes) {
      throw new Error(
        `File (${Math.round(bytes.byteLength / (1024 * 1024))} MB) exceeds server extraction ceiling`,
      );
    }
    return bytes;
  }

  const manifest = await fetchChunkedManifest(fileUrl);
  if (manifest.totalSize > maxBytes) {
    throw new Error(
      `File (${Math.round(manifest.totalSize / (1024 * 1024))} MB) exceeds server extraction ceiling`,
    );
  }

  const buffers: Uint8Array[] = [];
  let total = 0;
  for (const part of manifest.chunks) {
    const r = await fetch(part.url, {
      cache: "no-store",
      signal: AbortSignal.timeout(45_000),
    });
    if (!r.ok) throw new Error(`Chunk fetch failed: HTTP ${r.status}`);
    const cl = Number(r.headers.get("content-length") ?? 0);
    if (Number.isFinite(cl) && total + cl > maxBytes) {
      throw new Error(
        `Chunked file exceeds server extraction ceiling (${Math.round(maxBytes / (1024 * 1024))} MB)`,
      );
    }
    const buf = new Uint8Array(await r.arrayBuffer());
    total += buf.byteLength;
    if (total > maxBytes) {
      throw new Error(
        `Chunked file exceeds server extraction ceiling (${Math.round(maxBytes / (1024 * 1024))} MB)`,
      );
    }
    buffers.push(buf);
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const buf of buffers) {
    out.set(buf, offset);
    offset += buf.byteLength;
  }
  return out;
}

interface ResolvedSlice {
  url: string;
  localStart: number;
  localEnd: number;
  length: number;
}

function parseHttpRange(
  rangeHeader: string | null,
  totalSize: number,
): { start: number; end: number; isPartial: boolean } | null {
  if (!rangeHeader) {
    return { start: 0, end: totalSize - 1, isPartial: false };
  }
  const m = rangeHeader.trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!m) return null;

  const rawStart = m[1];
  const rawEnd = m[2];
  let start = 0;
  let end = totalSize - 1;

  if (rawStart === "" && rawEnd !== "") {
    // Suffix byte range: bytes=-500 (last 500 bytes)
    const suffixLen = Number(rawEnd);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return null;
    start = Math.max(0, totalSize - suffixLen);
    end = totalSize - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === "" ? totalSize - 1 : Math.min(totalSize - 1, Number(rawEnd));
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start > end ||
    start >= totalSize
  ) {
    return null;
  }

  return { start, end, isPartial: true };
}

function computeChunkSlices(
  manifest: ChunkedFileManifest,
  start: number,
  end: number,
): ResolvedSlice[] {
  const slices: ResolvedSlice[] = [];
  let cursor = 0;
  for (const part of manifest.chunks) {
    const partStart = cursor;
    const partEnd = cursor + part.size - 1;
    cursor += part.size;

    if (partEnd < start) continue;
    if (partStart > end) break;

    const overlapStart = Math.max(start, partStart);
    const overlapEnd = Math.min(end, partEnd);
    slices.push({
      url: part.url,
      localStart: overlapStart - partStart,
      localEnd: overlapEnd - partStart,
      length: overlapEnd - overlapStart + 1,
    });
  }
  return slices;
}

/**
 * Stream a `.mlchunk.json` chunked book with full HTTP `Range` (206 Partial Content)
 * and constant-memory sequential streaming across chunks — PDF.js byte-range requests
 * hit ONLY the single overlapping chunk!
 */
export async function streamChunkedBookResponse(opts: {
  manifestUrl: string;
  rangeHeader: string | null;
  contentType: string;
  extraHeaders?: Record<string, string>;
}): Promise<Response> {
  const manifest = await fetchChunkedManifest(opts.manifestUrl);
  const totalSize = manifest.totalSize;
  const parsedRange = parseHttpRange(opts.rangeHeader, totalSize);

  if (!parsedRange) {
    return new Response("Requested Range Not Satisfiable", {
      status: 416,
      headers: { "Content-Range": `bytes */${totalSize}` },
    });
  }

  const { start, end, isPartial } = parsedRange;
  const contentLength = end - start + 1;
  const slices = computeChunkSlices(manifest, start, end);

  const headers = new Headers();
  headers.set("Content-Type", opts.contentType);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Content-Length", String(contentLength));
  headers.set("Cache-Control", "private, max-age=3600");
  if (isPartial) {
    headers.set("Content-Range", `bytes ${start}-${end}/${totalSize}`);
  }
  if (opts.extraHeaders) {
    for (const [k, v] of Object.entries(opts.extraHeaders)) {
      headers.set(k, v);
    }
  }

  // Fast path: 99% of PDF.js Range requests land inside a single chunk!
  if (slices.length === 1) {
    const s = slices[0];
    const upstream = await fetch(s.url, {
      headers: { Range: `bytes=${s.localStart}-${s.localEnd}` },
      cache: "no-store",
    });
    if (!upstream.ok && upstream.status !== 206) {
      return new Response(`Upstream chunk error (${upstream.status})`, { status: 502 });
    }
    return new Response(upstream.body, {
      status: isPartial ? 206 : 200,
      headers,
    });
  }

  // Multi-chunk stream (full download or boundary-crossing range): stream sequentially in constant memory!
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (const s of slices) {
          const upstream = await fetch(s.url, {
            headers: { Range: `bytes=${s.localStart}-${s.localEnd}` },
            cache: "no-store",
          });
          if (!upstream.ok && upstream.status !== 206) {
            throw new Error(`Chunk fetch failed (${upstream.status})`);
          }
          if (!upstream.body) continue;
          const reader = upstream.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) controller.enqueue(value);
          }
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });

  return new Response(stream, {
    status: isPartial ? 206 : 200,
    headers,
  });
}
