import { NextResponse } from "next/server";
import { body, checkOrigin, context, failure, requireModule } from "@/lib/kfid/server";
import { machineDocumentChangeSchema } from "@/lib/documents/model";
import { machineDocumentFile, removeMachineDocument, renameMachineDocument } from "@/lib/documents/machine-server";

export const dynamic = "force-dynamic";

/** The name in Content-Disposition: plain ASCII for old clients, the real name in UTF-8 beside it (as app/api/documents/[id]). */
const disposition = (name: string) => `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`;

/**
 * One of a machine's documents (Dokument på maskinen, 0.98.0): GET downloads it – always as an attachment, never shown inline, and
 * only once the virus scan says clean; PATCH renames it; DELETE removes it for good with its bytes (the page asks first).
 * lib/documents/machine-server.ts holds every check.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await context();
    const { id } = await params;
    const file = await machineDocumentFile(ctx, id);
    return new Response(file.bytes, { headers: {
      "Content-Type": file.mimeType, "Content-Disposition": disposition(file.name),
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'",
    } });
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    checkOrigin(request);
    const ctx = await context();
    requireModule(ctx, "upkeep");
    const { id } = await params;
    const input = machineDocumentChangeSchema.parse(await body(request));
    return NextResponse.json({ document: await renameMachineDocument(ctx, id, input.name) });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    checkOrigin(request);
    const ctx = await context();
    requireModule(ctx, "upkeep");
    const { id } = await params;
    return NextResponse.json(await removeMachineDocument(ctx, id));
  } catch (error) {
    return failure(error);
  }
}
