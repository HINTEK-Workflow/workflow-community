import { NextResponse } from "next/server";
import { BodyTooLarge, readLimitedText } from "@/lib/security/limited-body";
import { applyReceipt } from "@/lib/sms/receipt-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * SMS-leverantörernas leveransrapporter (2026-12-01). Called by the provider, never by a browser: no session and no
 * Origin – the company's random token in the address is the check (lib/sms/receipt-server.ts). The body is limited to 16 kB,
 * and the answer is always empty: 204 when read (or ignored), 403 for a wrong token. 46elks and Generic POST; Compaya (proSMS)
 * reports with GET.
 */
async function handle(request: Request) {
  const url = new URL(request.url);
  let body = "";
  if (request.method === "POST") {
    try { body = await readLimitedText(request, 16_000); }
    catch (error) { return new NextResponse(null, { status: error instanceof BodyTooLarge ? 413 : 400 }); }
  }
  try {
    const result = await applyReceipt(url.searchParams.get("org") ?? "", url.searchParams.get("t") ?? "", {
      method: request.method, contentType: request.headers.get("content-type") ?? "", body, query: url.searchParams,
    });
    return new NextResponse(null, { status: result === "denied" ? 403 : 204 });
  } catch {
    // The provider tries again later; nothing of the request is logged.
    return new NextResponse(null, { status: 503 });
  }
}

export const POST = handle;
export const GET = handle;
