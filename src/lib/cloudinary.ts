import { auth } from "./firebase/client";

export type UploadKind = "pdf" | "epub" | "audio" | "cover";

/** Maps upload kind → Cloudinary resource_type. */
export function resourceTypeFor(kind: UploadKind): "image" | "raw" | "video" {
  if (kind === "cover") return "image";
  if (kind === "audio") return "video"; // Cloudinary handles audio under "video"
  return "raw"; // pdf, epub
}

/** Max bytes per kind — supports up to 200 MB PDFs & 100 MB EPUBs via automatic 8 MB chunking on Cloudinary free tier. */
export const MAX_BYTES: Record<UploadKind, number> = {
  pdf: 200 * 1024 * 1024,
  epub: 100 * 1024 * 1024,
  audio: 100 * 1024 * 1024,
  cover: 10 * 1024 * 1024,
};

/** Safe single-part ceiling for Cloudinary raw uploads (free tier hard cap is 10,485,760 bytes). */
const RAW_SINGLE_LIMIT_BYTES = 9 * 1024 * 1024;
const RAW_CHUNK_BYTES = 8 * 1024 * 1024;

export interface UploadResult {
  secure_url: string;
  public_id: string;
  bytes: number;
  duration?: number; // present for video/audio
  format?: string;
  resource_type: "image" | "raw" | "video";
}

interface SignResponse {
  signature: string;
  timestamp: number;
  api_key: string;
  cloud_name: string;
  folder: string;
  public_id?: string;
  resource_type: "image" | "raw" | "video";
  upload_url: string;
}

async function fetchSignature(
  folder: string,
  publicId: string,
  resourceType: "image" | "raw" | "video",
): Promise<SignResponse> {
  const user = auth.currentUser;
  if (!user) throw new Error("Not signed in");
  const token = await user.getIdToken();
  const res = await fetch("/api/upload/sign", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      folder,
      public_id: publicId,
      resource_type: resourceType,
    }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? "Could not sign upload");
  }
  return res.json();
}

export interface UploadOptions {
  file: File;
  kind: UploadKind;
  bookId: string;
  /** Optional custom Cloudinary folder (used by sandboxed member uploads). */
  folderOverride?: string;
  /** Optional progress callback (0–100). */
  onProgress?: (pct: number) => void;
  /** Optional AbortSignal so the caller can cancel. */
  signal?: AbortSignal;
}

function postSingleBlobToCloudinary(opts: {
  blob: Blob;
  filename: string;
  sig: SignResponse;
  onProgress?: (loaded: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<{
  secure_url: string;
  public_id: string;
  bytes: number;
  duration?: number;
  format?: string;
}> {
  const { blob, filename, sig, onProgress, signal } = opts;
  const form = new FormData();
  form.append("file", blob, filename);
  form.append("api_key", sig.api_key);
  form.append("timestamp", String(sig.timestamp));
  form.append("signature", sig.signature);
  form.append("folder", sig.folder);
  if (sig.public_id) form.append("public_id", sig.public_id);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", sig.upload_url);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(e.loaded, e.total);
      }
    };
    xhr.onerror = () => reject(new Error("Network error during upload"));
    xhr.onabort = () => reject(new DOMException("Upload aborted", "AbortError"));
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        try {
          const err = JSON.parse(xhr.responseText);
          reject(new Error(err.error?.message ?? `Upload failed (${xhr.status})`));
        } catch {
          reject(new Error(`Upload failed (${xhr.status})`));
        }
        return;
      }
      try {
        resolve(JSON.parse(xhr.responseText));
      } catch {
        reject(new Error("Could not parse Cloudinary response"));
      }
    };
    if (signal) {
      if (signal.aborted) {
        xhr.abort();
        return;
      }
      signal.addEventListener("abort", () => xhr.abort(), { once: true });
    }
    xhr.send(form);
  });
}

/**
 * Uploads `file` directly from the browser to Cloudinary via a server-signed
 * request. Any PDF/EPUB larger than 9 MB is automatically split into 8 MB raw
 * chunks + a tiny `.mlchunk.json` manifest so up to 200 MB books upload cleanly
 * on Cloudinary's free tier and stream with full HTTP byte-range support!
 */
export async function uploadFile({
  file,
  kind,
  bookId,
  folderOverride,
  onProgress,
  signal,
}: UploadOptions): Promise<UploadResult> {
  if (file.size > MAX_BYTES[kind]) {
    throw new Error(
      `File too large. Max for ${kind.toUpperCase()} is ${Math.round(
        MAX_BYTES[kind] / (1024 * 1024),
      )} MB.`,
    );
  }

  const folder = folderOverride || `my-library/books/${bookId}/${kind}`;
  const stamp = Date.now();
  const resourceType = resourceTypeFor(kind);

  // Chunked upload path for raw PDF/EPUB > 9 MB (bypasses Cloudinary's 10 MB single-raw cap cleanly!)
  if (resourceType === "raw" && file.size > RAW_SINGLE_LIMIT_BYTES) {
    const totalParts = Math.ceil(file.size / RAW_CHUNK_BYTES);
    const uploadedChunks: Array<{ url: string; publicId: string; size: number }> = [];
    let uploadedBytesSoFar = 0;

    for (let i = 0; i < totalParts; i++) {
      if (signal?.aborted) {
        throw new DOMException("Upload aborted", "AbortError");
      }
      const start = i * RAW_CHUNK_BYTES;
      const end = Math.min(file.size, start + RAW_CHUNK_BYTES);
      const chunkBlob = file.slice(start, end, "application/octet-stream");
      const partIdx = String(i).padStart(3, "0");
      const partPublicId = `${bookId}-${kind}-${stamp}-p${partIdx}.bin`;
      const sig = await fetchSignature(folder, partPublicId, "raw");

      const data = await postSingleBlobToCloudinary({
        blob: chunkBlob,
        filename: `part-${partIdx}.bin`,
        sig,
        signal,
        onProgress: (loaded) => {
          if (onProgress) {
            const pct = Math.min(
              98,
              Math.round(((uploadedBytesSoFar + loaded) / file.size) * 100),
            );
            onProgress(pct);
          }
        },
      });

      uploadedBytesSoFar += chunkBlob.size;
      uploadedChunks.push({
        url: data.secure_url,
        publicId: data.public_id,
        size: chunkBlob.size,
      });
    }

    const manifestPayload = {
      type: "ml-chunked-v1" as const,
      totalSize: file.size,
      contentType:
        kind === "pdf"
          ? "application/pdf"
          : kind === "epub"
            ? "application/epub+zip"
            : file.type || "application/octet-stream",
      chunks: uploadedChunks,
    };
    const manifestBlob = new Blob([JSON.stringify(manifestPayload)], {
      type: "application/json",
    });
    const manifestPublicId = `${bookId}-${kind}-${stamp}.mlchunk.json`;
    const manifestSig = await fetchSignature(folder, manifestPublicId, "raw");
    const manifestRes = await postSingleBlobToCloudinary({
      blob: manifestBlob,
      filename: `${bookId}.mlchunk.json`,
      sig: manifestSig,
      signal,
    });
    onProgress?.(100);

    return {
      secure_url: manifestRes.secure_url,
      public_id: manifestRes.public_id,
      bytes: file.size,
      format: kind,
      resource_type: "raw",
    };
  }

  // Standard 1-shot upload for files <= 9 MB (or cover images / audio)
  const ext = kind === "pdf" || kind === "epub" ? `.${kind}` : "";
  const publicId = `${bookId}-${kind}-${stamp}${ext}`;
  const sig = await fetchSignature(folder, publicId, resourceType);
  const data = await postSingleBlobToCloudinary({
    blob: file,
    filename: file.name,
    sig,
    signal,
    onProgress: (loaded, total) => {
      if (onProgress && total > 0) {
        onProgress(Math.round((loaded / total) * 100));
      }
    },
  });

  return {
    secure_url: data.secure_url,
    public_id: data.public_id,
    bytes: data.bytes,
    duration: data.duration,
    format: data.format,
    resource_type: resourceType,
  };
}

/** Delete a file from Cloudinary by public_id (admin only). */
export async function deleteFile(
  publicId: string,
  resourceType: "image" | "raw" | "video",
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error("Not signed in");
  const token = await user.getIdToken();
  const res = await fetch("/api/upload/delete", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ public_id: publicId, resource_type: resourceType }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? "Delete failed");
  }
}

/** Force-download URL for a Cloudinary asset.
 *
 * Cloudinary's fl_attachment:filename flag does NOT want a file extension or
 * special characters — it appends the right extension based on the resource's
 * format. A filename like "Foo Bar.pdf" produces a 400 because the dot breaks
 * URL parsing. We strip extensions and special chars to keep it safe. */
export function downloadUrl(secureUrl: string, filename?: string): string {
  if (!filename) {
    return secureUrl.replace("/upload/", "/upload/fl_attachment/");
  }
  // Strip extension, replace anything non-alphanumeric (besides _-) with _,
  // then URL-encode for the path segment.
  const clean = filename
    .replace(/\.[^./]+$/, "") // drop last extension
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80); // keep URLs sane
  const flag = clean
    ? `fl_attachment:${encodeURIComponent(clean)}`
    : "fl_attachment";
  return secureUrl.replace("/upload/", `/upload/${flag}/`);
}

// ---------------------------------------------------------------------------
// File-proxy URLs (Phase 5)
// ---------------------------------------------------------------------------

import { auth as _auth } from "./firebase/client";

/**
 * Build a same-origin URL for a book file, served through our /api/file proxy.
 * The user's Firebase ID token is appended as ?t=... so readers, audio
 * elements, etc. can authenticate without setting headers.
 *
 * Use this for: PDF reader, EPUB reader, audio player, download buttons.
 * Don't use the raw Cloudinary URL on the client anymore.
 */
export async function proxyFileUrl(
  bookId: string,
  kind: "pdf" | "epub" | "audio",
  options: { download?: boolean } = {},
): Promise<string> {
  const u = _auth.currentUser;
  if (!u) throw new Error("Not signed in");
  const token = await u.getIdToken();
  const dl = options.download ? "&dl=1" : "";
  return `/api/file/${bookId}/${kind}?t=${encodeURIComponent(token)}${dl}`;
}
