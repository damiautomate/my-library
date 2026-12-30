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

  let folder = (body.folder ?? "my-library").trim().replace(/\\/g, "/");
  const publicId = body.public_id?.trim();
  const rawResourceType = body.resource_type ?? "image";
  if (
    rawResourceType !== "image" &&
    rawResourceType !== "raw" &&
    rawResourceType !== "video"
  ) {
    return NextResponse.json(
      { error: "Invalid resource_type" },
      { status: 400 },
    );
  }
  const resourceType: ResourceType = rawResourceType;

  // Reject path traversal segments in folder or public_id
  const folderSegments = folder.split("/").filter(Boolean);
  if (
    folderSegments.some((seg) => seg === "." || seg === ".." || !/^[A-Za-z0-9._-]+$/.test(seg))
  ) {
    return NextResponse.json({ error: "Invalid upload folder" }, { status: 400 });
  }
  folder = folderSegments.join("/") || "my-library";

  if (
    publicId &&
    (publicId.includes("/") ||
      publicId.includes("\\") ||
      publicId.includes("..") ||
      !/^[A-Za-z0-9._-]{1,180}$/.test(publicId))
  ) {
    return NextResponse.json({ error: "Invalid public_id" }, { status: 400 });
  }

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
