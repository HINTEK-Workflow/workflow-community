import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword } from "@/lib/auth/password";
import { COMMON_PASSWORD_REFUSAL, isCommonPassword } from "@/lib/auth/common-password";
import { sendVerificationEmail } from "@/lib/auth/service";
import { REGISTRATION_COOKIE, RegistrationError, checkCompany, documentsFor, companyInputSchema, createRegistrationIntent, registerAccount, registrationOpen, registrationStorageMode } from "@/lib/auth/registration";
import { betaRulesNow, companyInvite } from "@/lib/beta-server";
import { inviteNote } from "@/lib/beta";
import { registrationDocuments } from "@/lib/legal";
import { env } from "@/lib/env";
import { ApiError, body, checkOrigin, failure } from "@/lib/kfid/server";
import { hitRateLimit, RATE_RULES } from "@/lib/security/rate-limit";
import { clientIp } from "@/lib/security/client-ip";

export const dynamic = "force-dynamic";

const LINK_OF: Record<string, string> = { TERMS: "/legal/terms", PRIVACY: "/legal/privacy", DPA: "/legal/dpa", BETA: "/legal/beta" };
/** The checkbox's words for a beta tester (2026-12-02): "betavillkoren och integritetspolicyn". */
const LABEL_OF: Record<string, string> = { TERMS: "tjänstevillkoren", PRIVACY: "integritetspolicyn", DPA: "personuppgiftsbiträdesavtalet", BETA: "betavillkoren" };
type Shown = Awaited<ReturnType<typeof registrationDocuments>>[number];
const shown = (document: Shown, beta: boolean) => ({ id: document.id, title: document.title, version: document.version, contentHash: document.contentHash, href: LINK_OF[document.type] ?? "/legal/terms", ...(beta ? { label: LABEL_OF[document.type] } : {}) });
const NO_STORE = { "Cache-Control": "no-store" };

/**
 * What the registration page needs: whether it is open, and the documents the one checkbox accepts. With ?email=
 * (limited per address) also what an invitation gives that address (Bjud in kundföretag, 0.98.0; it replaced the beta testers
 * list of 2026-12-02): `invited`, and for a beta tester the beta rules that are on – the beta terms instead of the terms, the
 * number optional, free – with the page's note in plain words. It never says whether the address has an account.
 */
export async function GET(request: Request) {
  try {
    const email = new URL(request.url).searchParams.get("email");
    if (email !== null) {
      if (!(await hitRateLimit(RATE_RULES.registerDocuments, clientIp(request.headers))).allowed) throw new ApiError(429, "För många försök. Vänta en stund och försök igen.");
      const parsed = z.email().max(254).safeParse(email.trim().toLowerCase());
      const invite = parsed.success ? await companyInvite(parsed.data) : null;
      if (invite) {
        const rules = await betaRulesNow();
        const betaTerms = invite.beta && rules.betaTerms;
        const about = { invited: true, beta: invite.beta, free: invite.beta && rules.free, optionalNumber: invite.beta && rules.orgNumberOptional,
          note: inviteNote({ beta: invite.beta, free: rules.free, betaTerms, orgNumberOptional: rules.orgNumberOptional }) };
        try {
          const documents = betaTerms ? await documentsFor(true) : await registrationDocuments(await registrationStorageMode());
          return NextResponse.json({ open: true, ...about, documents: documents.map((document) => shown(document, betaTerms)) }, { headers: NO_STORE });
        } catch (error) { if (error instanceof RegistrationError) return NextResponse.json({ open: false, ...about, documents: [], error: error.message }, { headers: NO_STORE }); throw error; }
      }
    }
    if (!(await registrationOpen())) return NextResponse.json({ open: false, invited: false, beta: false, documents: [] }, { headers: NO_STORE });
    const documents = await registrationDocuments(await registrationStorageMode());
    return NextResponse.json({ open: true, invited: false, beta: false, documents: documents.map((document) => shown(document, false)) }, { headers: NO_STORE });
  } catch (error) {
    return failure(error);
  }
}

// Ten tries an hour per address keeps automated sign-ups out; a person never needs more. Counted in the database and
// keyed by the address the proxy vouches for (security review 2026-10-04).
async function limit(request: Request) {
  if (!(await hitRateLimit(RATE_RULES.register, clientIp(request.headers))).allowed) throw new ApiError(429, "För många försök. Vänta en stund och försök igen.");
}

const emailSchema = companyInputSchema.extend({
  mode: z.literal("email"),
  name: z.string().trim().min(2, "Ange ditt namn.").max(200),
  email: z.email("Ange en giltig e-postadress.").max(254),
  password: z.string().min(12, "Lösenordet behöver minst 12 tecken.").max(72).refine((value) => Buffer.byteLength(value) <= 72, "Lösenordet får vara högst 72 byte.").refine((value) => !isCommonPassword(value), COMMON_PASSWORD_REFUSAL),
});
// The address typed on the page, when there is one (0.98.0): it tells an invited sign-up before Google answers. Only a hint –
// the account is created for the address Google vouches for, checked again then.
const googleSchema = companyInputSchema.extend({ mode: z.literal("google"), email: z.union([z.email().max(254), z.literal("")]).optional() });

/**
 * Skapa konto (2026-10-03). E-post: the company and its owner are created and a verification mail is sent.
 * Google: the company details are checked and wait in a signed, short-lived cookie until Google has signed the person
 * in (lib/auth/config.ts creates the account then).
 */
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    await limit(request);
    const raw = await body(request);
    if (raw?.mode === "google") {
      const input = googleSchema.parse(raw);
      try { await checkCompany(input, input.email ? input.email.trim().toLowerCase() : null); } catch (error) { if (error instanceof RegistrationError) throw new ApiError(error.status, error.message); throw error; }
      const intent = createRegistrationIntent(input);
      const response = NextResponse.json({ ok: true });
      response.cookies.set(REGISTRATION_COOKIE, intent.value, { httpOnly: true, sameSite: "lax", secure: env.APP_URL.startsWith("https://"), path: "/", maxAge: intent.maxAge });
      return response;
    }
    const input = emailSchema.parse(raw);
    try { await registerAccount(input, { email: input.email, name: input.name, passwordHash: await hashPassword(input.password), emailVerified: false }); }
    catch (error) { if (error instanceof RegistrationError) throw new ApiError(error.status, error.message); throw error; }
    await sendVerificationEmail(input.email).catch(() => undefined);
    return NextResponse.json({ ok: true, email: input.email.trim().toLowerCase() }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
