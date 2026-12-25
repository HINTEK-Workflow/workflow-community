import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { RegisterForm } from "@/features/auth/components/register-form";
import { getCurrentUser } from "@/lib/auth/session";
import { googleKeysConfigured, googleSignInAllowed } from "@/lib/auth/login-settings";
import { registrationOpen } from "@/lib/auth/registration";
import { anyCompanyInviteOpen } from "@/lib/beta-server";
import { publicInstance } from "@/lib/instance";
import { startHref } from "@/lib/public-site";

export const metadata: Metadata = { title: "Skapa konto" };

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Skapa konto (2026-10-03): only while "Tillåt nya konton" is on, or for an invited address. */
export default async function RegisterPage({ searchParams }: { searchParams: SearchParams }) {
  if (await getCurrentUser()) redirect("/");
  const params = await searchParams;
  const error = Array.isArray(params.error) ? params.error[0] : params.error;
  // Bjud in kundföretag (0.98.0; in place of the beta testers list of 2026-12-02): with new accounts closed the form is still
  // shown while an invitation is open; the server lets only the invited addresses through.
  const open = await registrationOpen();
  const inviteOnly = !open && (await anyCompanyInviteOpen());
  if (!open && !inviteOnly)
    return <AuthShell title="Skapa konto" description="Nya konton kan inte skapas just nu.">
      <p className="text-sm text-muted-foreground">Har du fått en inbjudan? Följ länken i inbjudan. Annars kan du <Link href="/login" className="font-medium text-primary underline underline-offset-4">logga in</Link>.</p>
      {/* The way on while Cloud is not open (granskningen 2026-12-23): the newsletter on the start page tells when it opens. */}
      {publicInstance().community ? null : <p className="mt-3 text-sm"><a href={`${startHref().replace(/\/$/, "")}/#nyhetsbrev`} className="font-medium text-primary underline underline-offset-4" data-testid="register-notify">Säg till när Cloud öppnar</a></p>}
    </AuthShell>;
  const googleEnabled = publicInstance().features.googleSignIn && await googleSignInAllowed() && await googleKeysConfigured();
  const known: Record<string, string> = { google_unverified_email: "Google-kontot måste ha en verifierad e-postadress." };
  return <AuthShell title="Skapa konto" description={inviteOnly ? "Just nu kan bara inbjudna skapa konto. Skriv e-postadressen som inbjudan skickades till." : `Kom igång med ${publicInstance().name}. Konton är för företag, både aktiebolag och enskilda firmor, inte för privatpersoner.`}>
    <RegisterForm googleEnabled={googleEnabled} inviteOnly={inviteOnly} initialError={error ? known[error] ?? error : undefined} />
  </AuthShell>;
}
