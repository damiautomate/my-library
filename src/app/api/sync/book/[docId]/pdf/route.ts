import { NextRequest } from "next/server";
import { handleDesktopUpload } from "@/lib/desktop-sync-upload";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function PUT(
  req: NextRequest,
  { params }: { params: { docId: string } },
) {
  return handleDesktopUpload(req, params.docId);
}

export async function POST(
  req: NextRequest,
  { params }: { params: { docId: string } },
) {
  return handleDesktopUpload(req, params.docId);
}
