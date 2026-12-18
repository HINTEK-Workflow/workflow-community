import QRCode from "qrcode";
import { z } from "zod";
import { absoluteUrl } from "@/lib/env";
import { ApiError, context, failure, requireCloudStorage, requireModule } from "@/lib/kfid/server";
import { readableRoundId } from "@/lib/kfid/rounds-server";
import { canReadRounds } from "@/lib/workflow/permissions";
import { roundLabelPath } from "@/lib/workflow/navigation";

export const dynamic = "force-dynamic";

/**
 * A round's own QR code as SVG (2026-12-03: "ta fram mobilen, scanna QR-koden och komma till rätt rond direkt"): made on
 * this server with the qrcode package, no outside service, with the same checks as a place's code (app/api/places/qr) – the
 * person's company in Cloud, the Driftronder module and the right to read rounds, and the round must be one they may see. The
 * code holds only the round's short address (`/r/<id>`); scanned without being signed in it leads to the login and then to the round.
 */
export async function GET(request: Request) {
  try {
    const ctx = await context();
    requireCloudStorage(ctx);
    requireModule(ctx, "rounds");
    if (!canReadRounds(ctx.admin, ctx.workflowPermissions)) throw new ApiError(403, "Du saknar behörighet att se driftronder.");
    const id = z.string().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/).parse(new URL(request.url).searchParams.get("id"));
    const round = await readableRoundId(ctx, id);
    if (!round) throw new ApiError(404, "Ronden finns inte, eller så får du inte se den.");
    const svg = await QRCode.toString(absoluteUrl(roundLabelPath(round)), { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#000000", light: "#ffffff" } });
    return new Response(svg, { headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    return failure(error);
  }
}
