import { NextRequest, NextResponse } from "next/server";
import { verifyRequestUser } from "@/lib/server-auth";
import { cleanIsbn, isValidIsbn, lookupIsbn } from "@/lib/isbn-lookup";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface FetchBody {
  isbn?: string;
}

export async function POST(req: NextRequest) {
  const caller = await verifyRequestUser(req);
  if (caller instanceof NextResponse) return caller;
  if (!caller.isAdmin && !caller.canAddBooks) {
    return NextResponse.json({ error: "Upload permission required" }, { status: 403 });
  }

  let body: FetchBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const isbn = cleanIsbn(body.isbn ?? "");
  if (!isValidIsbn(isbn)) {
    return NextResponse.json(
      { error: "Provide a valid ISBN-10 or ISBN-13." },
      { status: 400 },
    );
  }

  const apiKey = process.env.GOOGLE_BOOKS_API_KEY;
  console.info(`[fetch-isbn] Looking up ${isbn} (apiKey: ${!!apiKey})`);

  const result = await lookupIsbn(isbn);
  if (result) return NextResponse.json(result);

  console.info(`[fetch-isbn] All sources missed for ${isbn}`);
  return NextResponse.json(
    {
      error: apiKey
        ? `No book found for ISBN ${isbn} in any source. Try entering details manually.`
        : `No book found for ISBN ${isbn}. (Tip: ask the librarian to set GOOGLE_BOOKS_API_KEY in Vercel to avoid the shared anonymous quota.)`,
    },
    { status: 404 },
  );
}
