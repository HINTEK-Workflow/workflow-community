import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, checkOrigin, context, failure, requireModule } from "@/lib/kfid/server";
import { readLimitedFormData } from "@/lib/security/limited-body";
import { machineDocumentListQuerySchema } from "@/lib/documents/model";
import { listMachineDocuments, uploadMachineDocument } from "@/lib/documents/machine-server";

export const dynamic = "force-dynamic";

/**
 * Dokument på maskinen (0.98.0): GET lists a machine's own documents (?machinePartId=); POST uploads one file to the machine.
 * lib/documents/machine-server.ts holds every check (the session, the company, Underhåll's right, Cloud's write right).
 */
export async function GET(request: Request) {
  try {
    const ctx = await context();
    return NextResponse.json(await listMachineDocuments(ctx, machineDocumentListQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams))), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const ctx = await context();
    requireModule(ctx, "upkeep");
    if (Number(request.headers.get("content-length")) > 12_000_000) throw new ApiError(413, "Filen får vara högst 10 MB.");
    const form = await readLimitedFormData(request, 12_000_000);
    const file = form.get("file");
    if (!(file instanceof File)) throw new ApiError(400, "Välj en fil.");
    const machinePartId = z.string().min(1).max(100).parse(form.get("machinePartId"));
    // The right, Cloud's write right and the machine are checked in uploadMachineDocument, before anything is stored.
    return NextResponse.json(await uploadMachineDocument(ctx, { machinePartId, file }));
  } catch (error) {
    return failure(error);
  }
}
