import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ISSUES_VIEW, REPORT_PATH } from "@ee/present";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { ReportPageForm } from "@/features/report/report-page-form";
import { publicInstance } from "@/lib/instance";
import { getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return { title: `Rapportera fel eller förslag | ${publicInstance().name}`, robots: { index: false, follow: false } };
}

/**
 * Rapportera fel eller förslag (2026-11-13): a public page with a plain form, linked from the landing page's footer, the
 * login page and the demo. Only with the commercial part; without it the page does not exist. ?fran=demo when the demo opened
 * it, ?sida= the page the person came from.
 *
 * Ärenden (2026-12-03): a signed-in person sends and follows their issues inside Workflow (?view=issues), so this page is
 * the plain form for a visitor who is not signed in, without pictures. A signed-in person who lands here gets the form and a
 * short line with the way to Ärenden. ?visa=mina (the address of the first Mina ärenden, in older mails) leads to Ärenden.
 */
export default async function ReportPage({ searchParams }: { searchParams: Promise<{ fran?: string; sida?: string; visa?: string }> }) {
  if (!REPORT_PATH) notFound();
  const { fran, sida, visa } = await searchParams;
  const signedIn = Boolean(await getCurrentUser().catch(() => null));
  if (visa === "mina" && ISSUES_VIEW) redirect(signedIn ? ISSUES_VIEW : `/login?returnTo=${encodeURIComponent(ISSUES_VIEW)}`);
  return (
    <AuthShell title="Rapportera fel eller förslag" description="Berätta vad som inte fungerar eller vad som kan bli bättre.">
      <ReportPageForm source={fran === "demo" ? "demo" : undefined} page={typeof sida === "string" ? sida.slice(0, 300) : undefined} signedIn={signedIn && fran !== "demo"} />
    </AuthShell>
  );
}
