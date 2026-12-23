"use client";

import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import type { Note, StudioPageAnnotation } from "./types";

function hexToRgbTuple(hex?: string | null): [number, number, number] {
  const clean = (hex ?? "#E8C766").replace("#", "");
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  return [0.91, 0.78, 0.4];
}

const NAMED_COLORS: Record<string, [number, number, number]> = {
  yellow: [0.96, 0.78, 0.12],
  green: [0.12, 0.72, 0.44],
  blue: [0.23, 0.56, 0.92],
  pink: [0.94, 0.34, 0.46],
  violet: [0.56, 0.38, 0.92],
};

/**
 * Burn all user highlights, underlines, freehand pen ink strokes, and direct
 * on-page text notes into a real downloadable PDF copy (Chapter Reader Studio parity).
 */
export async function exportAnnotatedPdf(opts: {
  pdfUrl: string;
  bookTitle: string;
  notes: Note[];
  inkAnnotations?: Record<string, StudioPageAnnotation[]>;
}): Promise<void> {
  const res = await fetch(opts.pdfUrl);
  if (!res.ok) {
    throw new Error(`Could not fetch source PDF (${res.status})`);
  }
  const bytes = await res.arrayBuffer();
  const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();

  // 1. Burn Notebook highlights & underlines
  for (const n of opts.notes) {
    if (n.anchor.medium !== "pdf" || !n.anchor.page || !n.anchor.rects) continue;
    const pIdx = n.anchor.page - 1;
    if (pIdx < 0 || pIdx >= pages.length) continue;
    const page = pages[pIdx];
    const { width, height } = page.getSize();
    const [r, g, b] = hexToRgbTuple(n.color);

    for (const rect of n.anchor.rects) {
      const rx = rect.x * width;
      const rw = rect.w * width;
      const rh = rect.h * height;
      const ry = height - (rect.y + rect.h) * height;
      if (n.box) {
        page.drawRectangle({
          x: rx,
          y: ry,
          width: rw,
          height: rh,
          color: rgb(r, g, b),
          opacity: 0.22,
          borderColor: rgb(r, g, b),
          borderWidth: 1.8,
          borderOpacity: 0.9,
        });
      } else if (n.underline) {
        page.drawLine({
          start: { x: rx, y: Math.max(2, ry) },
          end: { x: rx + rw, y: Math.max(2, ry) },
          thickness: 1.7,
          color: rgb(r, g, b),
          opacity: 0.88,
        });
      } else {
        page.drawRectangle({
          x: rx,
          y: ry,
          width: rw,
          height: rh,
          color: rgb(r, g, b),
          opacity: 0.34,
        });
      }
    }
  }

  // 2. Burn Studio freehand pen ink & direct on-page text callouts
  for (const [pgKey, items] of Object.entries(opts.inkAnnotations ?? {})) {
    const pIdx = Number(pgKey) - 1;
    if (!Number.isFinite(pIdx) || pIdx < 0 || pIdx >= pages.length || !items) {
      continue;
    }
    const page = pages[pIdx];
    const { width, height } = page.getSize();

    for (const item of items) {
      const [cr, cg, cb] = NAMED_COLORS[item.color] ?? NAMED_COLORS.yellow;

      if (item.type === "ink" && item.points && item.points.length >= 2) {
        for (let i = 1; i < item.points.length; i++) {
          const [x0, y0] = item.points[i - 1];
          const [x1, y1] = item.points[i];
          page.drawLine({
            start: { x: x0 * width, y: height - y0 * height },
            end: { x: x1 * width, y: height - y1 * height },
            thickness: item.width ?? 2.4,
            color: rgb(cr, cg, cb),
            opacity: 0.85,
          });
        }
      } else if (item.type === "text" && item.text?.trim()) {
        const tx = Math.min(width - 140, Math.max(8, (item.x ?? 0.08) * width));
        const ty = Math.min(
          height - 20,
          Math.max(24, height - (item.y ?? 0.12) * height),
        );
        const lines = item.text.trim().slice(0, 260).split(/\r?\n/);
        const boxH = Math.max(22, lines.length * 12 + 10);
        page.drawRectangle({
          x: tx - 4,
          y: ty - boxH + 10,
          width: Math.min(200, width - tx - 4),
          height: boxH,
          color: rgb(1, 0.98, 0.85),
          borderColor: rgb(cr, cg, cb),
          borderWidth: 1,
          opacity: 0.94,
        });
        lines.forEach((ln, idx) => {
          page.drawText(ln.slice(0, 46), {
            x: tx,
            y: ty - idx * 12,
            size: 9,
            font,
            color: rgb(0.12, 0.1, 0.08),
          });
        });
      }
    }
  }

  const outBytes = await pdfDoc.save();
  const blob = new Blob([outBytes.buffer as ArrayBuffer], {
    type: "application/pdf",
  });
  const dlUrl = URL.createObjectURL(blob);
  const safeName =
    opts.bookTitle.replace(/[^a-zA-Z0-9 _-]+/g, "").trim() || "Book";
  const a = document.createElement("a");
  a.href = dlUrl;
  a.download = `${safeName} - Annotated.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(dlUrl), 5000);
}
