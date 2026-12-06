import { NextResponse } from "next/server";
import { ApiError, checkOrigin, context, failure, requireCloudStorage, requireCloudWriteAccess, requireModule } from "@/lib/kfid/server";
import { remove, store } from "@/lib/kfid/storage";
import { MAX_ATTACHMENT_BYTES, prepareAttachmentFile } from "@/lib/workflow/attachment-file";
import { readLimitedFormData } from "@/lib/security/limited-body";
import { callerOf } from "@/lib/maintenance/server";
import { addMapImage, requireMapImageUpload, unusedMapImages } from "@/lib/maintenance/image-map-server";

export const dynamic = "force-dynamic";

/**
 * Bildkartans bakgrundsbild (2026-12-05): a picture from the computer as a map's background, handled like a part's pictures
 * (app/api/maintenance/images: 10 MB, turned upright, made JPEG, the bytes private in lib/kfid/storage.ts). Only pictures; only who may
 * change Underhåll. The picture is the company's until a map uses it; one no map has taken within a day goes at the next upload.
 */
export async function POST(request: Request) {
  let storagePath: string | undefined;
  try {
    checkOrigin(request);
    const ctx = await context();
    requireCloudStorage(ctx);
    await requireCloudWriteAccess(ctx);
    requireModule(ctx, "upkeep");
    const caller = callerOf(ctx);
    requireMapImageUpload(caller);
    if (Number(request.headers.get("content-length")) > 12_000_000) throw new ApiError(413, "Filen får vara högst 10 MB.");
    const form = await readLimitedFormData(request, 12_000_000);
    const file = form.get("file");
    if (!(file instanceof File) || !file.size || file.size > MAX_ATTACHMENT_BYTES) throw new ApiError(400, "Välj en bild på högst 10 MB.");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new ApiError(400, "Välj en bild (JPG, PNG eller WebP).");
    const { buffer, mimeType, extension } = await prepareAttachmentFile(file);
    storagePath = await store(buffer, extension);
    const created = await addMapImage(caller, { filename: file.name.slice(0, 200) || "bild.jpg", storagePath, mimeType, size: buffer.length });
    storagePath = undefined;
    // Old pictures no map took: gone now (a failure here never undoes the upload).
    for (const old of await unusedMapImages(caller.organizationId).catch(() => [])) await remove(old).catch(() => undefined);
    return NextResponse.json(created);
  } catch (error) {
    if (storagePath) await remove(storagePath);
    return failure(error);
  }
}
