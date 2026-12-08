import { readFileSync } from "node:fs";
import path from "node:path";
import { context, failure, requireModule } from "@/lib/kfid/server";
import { callerOf, requireMaintenance } from "@/lib/maintenance/server";
import { SYMBOL_AI_PACKAGE_NAME, symbolAiPackageFiles } from "@/lib/maintenance/map-symbols";
import { ZipWriter } from "@/lib/kfid/zip-writer";

export const dynamic = "force-dynamic";

/**
 * Egna symboler → Exportera AI-paket (2026-12-07, as "Skapa formulär med extern AI", app/api/forms/admin/ai-skill): a zip with
 * the instructions, the list of symbols, the answer format and an example, for those who may change Underhåll. Only these texts –
 * nothing of the company. The example's drawing is Workflow's own Elcentral.
 */
export async function GET() {
  try {
    const ctx = await context();
    requireModule(ctx, "upkeep");
    requireMaintenance(callerOf(ctx), "edit");
    const svg = readFileSync(path.join(process.cwd(), "features/maintenance/image-map/material-symbols/own_set_1207_panel.svg"), "utf8");
    const example = svg.match(/<path d="([^"]+)"/)?.[1] ?? "M200-760H760V-200H200Z";
    const zip = new ZipWriter();
    const parts: Uint8Array[] = [];
    for (const file of symbolAiPackageFiles({ key: "panel", name: "Elcentral", path: example })) parts.push(...zip.file(`${SYMBOL_AI_PACKAGE_NAME}/${file.name}`, new TextEncoder().encode(file.content), { compress: true }));
    parts.push(zip.finish());
    return new Response(Buffer.concat(parts.map((part) => Buffer.from(part.buffer, part.byteOffset, part.byteLength))), { headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${SYMBOL_AI_PACKAGE_NAME}.zip"`,
      "Cache-Control": "private, no-store",
    } });
  } catch (error) {
    return failure(error);
  }
}
