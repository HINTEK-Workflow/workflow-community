import { context, failure, requireCloudStorage } from "@/lib/kfid/server";
import { read } from "@/lib/kfid/storage";
import { callerOf } from "@/lib/maintenance/server";
import { readableMapImage } from "@/lib/maintenance/image-map-server";

export const dynamic = "force-dynamic";

/** A map's uploaded background, for whoever may read Underhåll in the company (lib/maintenance/image-map-server.ts). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await context();
    requireCloudStorage(ctx);
    const image = await readableMapImage(callerOf(ctx), (await params).id.slice(0, 100));
    return new Response(new Uint8Array(await read(image.storagePath)), { headers: { "Content-Type": image.mimeType, "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(image.filename)}`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) { return failure(error); }
}
