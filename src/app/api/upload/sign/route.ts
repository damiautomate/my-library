import { NextRequest, NextResponse } from "next/server";
import { v2 as cloudinary } from "cloudinary";
import { verifyRequestUser } from "@/lib/server-auth";

// Admin SDK at request time only — never statically render.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type ResourceType = "image" | "raw" | "video";

interface SignRequestBody {
  folder?: string;        // e.g. "my-library/books/{bookId}/pdf"
  public_id?: string;     // e.g. "{bookId}-pdf"
  resource_type?: ResourceType;
}

export async function POST(req: NextRequest) {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;
  if (!caller.isAdmin && !caller.canAddBooks) {
    return NextResponse.json(
      { error: "Uploading books is not enabled on your account yet." },
      { status: 403 },
    );
  }

  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    return NextResponse.json(
      { error: "Cloudinary credentials missing on server" },
      { status: 500 },
    );
  }

  let body: SignRequestBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  let folder = (body.folder ?? "my-library").trim();
  const publicId = body.public_id?.trim();
  const resourceType: ResourceType = body.resource_type ?? "image";

  // Non-admin members are strictly sandboxed to their own Cloudinary folder prefix
  if (!caller.isAdmin) {
    const allowedPrefix = `my-library/member-books/${caller.uid}/`;
    if (!folder.startsWith(allowedPrefix)) {
      folder = `${allowedPrefix}uploads`;
    }
  }

  // Build the params Cloudinary will sign. Cloudinary signs everything that
  // affects the upload outcome; keep this list minimal and deterministic.
  const timestamp = Math.floor(Date.now() / 1000);
  const paramsToSign: Record<string, string | number> = {
    folder,
    timestamp,
  };
  if (publicId) paramsToSign.public_id = publicId;

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
  });

  const signature = cloudinary.utils.api_sign_request(
    paramsToSign,
    apiSecret,
  );

  return NextResponse.json({
    signature,
    timestamp,
    api_key: apiKey,
    cloud_name: cloudName,
    folder,
    public_id: publicId,
    resource_type: resourceType,
    upload_url: `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`,
  });
}
