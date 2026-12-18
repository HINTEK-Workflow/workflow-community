import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { roundLabelPath, roundScanHref } from "@/lib/workflow/navigation";

export const dynamic = "force-dynamic";

/**
 * The address on a round's own QR label (2026-12-03: "scanna QR-koden och komma till rätt rond direkt"), modelled on a
 * place's label (app/p/[id]). Scanned with the phone's camera or Skanna in the app: a signed-out person is sent to the login and
 * then back here; a signed-in person goes to the round's scan page, which opens the round's open protocol, or asks "<Rond> ska
 * göras i dag. Starta ronden?" (lib/workflow/place-scan.ts roundScanOutcome). The scan itself creates nothing: only the person's
 * Starta starts the round, the same way as Starta under Driftronder. The page and its API check that the round is the person's
 * company's and one they may see.
 */
export default async function RoundLabel({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const safe = /^[A-Za-z0-9_-]{1,100}$/.test(id) ? id : "";
  if (!safe) redirect("/");
  const user = await getCurrentUser();
  if (!user) redirect(`/login?returnTo=${encodeURIComponent(roundLabelPath(safe))}`);
  redirect(roundScanHref(safe));
}
