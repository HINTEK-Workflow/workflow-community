import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { RegisterForm } from "@/features/auth/components/register-form";
import { getCurrentUser } from "@/lib/auth/session";
import { googleKeysConfigured, googleSignInAllowed } from "@/lib/auth/login-settings";
import { registrationOpen, savedLoginRule } from "@/lib/auth/registration";
import { publicInstance } from "@/lib/instance";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Skapa konto (2026-10-03): only while "Tillåt nya konton" is on. */
export default async function RegisterPage({ searchParams }: { searchParams: SearchParams }) {
  if (await getCurrentUser()) redirect("/");
  const params = await searchParams;
  const error = Array.isArray(params.error) ? params.error[0] : params.error;
  // Betatestare (2026-12-02): with new accounts closed the form is still shown while the beta testers list has addresses; the
  // server lets only those addresses through.
  const open = await registrationOpen();
  const betaOnly = !open && Boolean((await savedLoginRule()).beta?.length);
  if (!open && !betaOnly)
    return <AuthShell title="Skapa konto" description="Nya konton kan inte skapas just nu.">
      <p className="text-sm text-muted-foreground">Har du fått en inbjudan? Följ länken i inbjudan. Annars kan du <Link href="/login" className="font-medium text-primary underline underline-offset-4">logga in</Link>.</p>
    </AuthShell>;
  const googleEnabled = publicInstance().features.googleSignIn && await googleSignInAllowed() && await googleKeysConfigured();
  const known: Record<string, string> = { google_unverified_email: "Google-kontot måste ha en verifierad e-postadress." };
  return <AuthShell title="Skapa konto" description={betaOnly ? "Just nu kan bara inbjudna betatestare skapa konto. Betan är gratis och ingen betalning krävs." : `Kom igång med ${publicInstance().name} gratis. Konton är för företag, både aktiebolag och enskilda firmor, inte för privatpersoner.`}>
    <RegisterForm googleEnabled={googleEnabled} initialError={error ? known[error] ?? error : undefined} />
  </AuthShell>;
}
