import { NextRequest } from "next/server";
import { handleDesktopUpload } from "@/lib/desktop-sync-upload";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function PUT(req: NextRequest) {
  return handleDesktopUpload(req);
}

export async function POST(req: NextRequest) {
  return handleDesktopUpload(req);
}
