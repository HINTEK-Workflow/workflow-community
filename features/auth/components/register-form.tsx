"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { Building2, CheckCircle2, LoaderCircle, Mail } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { normalizePartyNumber } from "@/lib/kfid/org-number";
import { blankCompanyDetails, CompanyDetailsFields, type CompanyDetailsValue } from "@/features/kfid/company-details-form";
import { ConsentGate } from "@/components/consent-gate";
import { clientExtensions } from "@ee/client";

const { FunnelBeacon, RegisterPriceNote } = clientExtensions;

type Document = { id: string; title: string; version: string; contentHash: string; href: string; label?: string };

/**
 * Skapa konto (2026-10-03): a low threshold – the organisation number, the company's name, the person and one
 * "jag har läst" checkbox. With e-mail and password, or with Google. The account starts free.
 *
 * The company's fields are the shared ones (company-details-form.tsx, 2026-11-04). Required here: a valid number and a
 * name. An address (SCB fills it in, or the person adds it) and a telephone number are optional; the rest a document needs
 * (säte, bankgiro, VAT number, F-skatt) is asked in Kom igång, so signing up stays short. Nobody is signed in, so the street is
 * a plain field here and the SCB lookup is the sign-up's own (open only while registration is open, limited per address).
 */
export function RegisterForm({ googleEnabled, inviteOnly = false, initialError }: { googleEnabled: boolean; /** New accounts are closed: only an invited address gets through. */ inviteOnly?: boolean; initialError?: string }) {
  const [documents, setDocuments] = useState<Document[] | null>(null);
  const [details, setDetails] = useState<CompanyDetailsValue>(blankCompanyDetails);
  const [addressOpen, setAddressOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [newsletter, setNewsletter] = useState(false);
  const [busy, setBusy] = useState<"email" | "google" | null>(null);
  const [error, setError] = useState(initialError ?? "");
  const [done, setDone] = useState<string | null>(null);
  // Bjud in kundföretag (0.98.0; the beta testers list before): once the address is typed the page asks what applies to it. An
  // invited address may sign up although new accounts are closed; an invited beta tester gets the beta rules that are on (the
  // beta terms instead of the terms, the number optional), and the box must be ticked again when the documents change.
  const [invite, setInvite] = useState<{ invited: boolean; beta: boolean; free: boolean; optionalNumber: boolean; note: string } | null>(null);
  const [inviteError, setInviteError] = useState("");
  const typedEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) ? email.trim().toLowerCase() : "";
  // A half-written address asks nothing (2026-12-03: the tick vanished when the address was pasted after it): what applied
  // to the last whole address stays until the next whole one or an empty field, so editing the address never flips the documents.
  const lookupEmail = typedEmail || (email.trim() ? null : "");
  // When the documents do change (another address, the beta terms) the box is cleared and the person is told why.
  const [acceptCleared, setAcceptCleared] = useState(false);
  useEffect(() => {
    if (lookupEmail === null) return;
    let active = true;
    const timer = setTimeout(() => {
      void fetch(lookupEmail ? `/api/register?email=${encodeURIComponent(lookupEmail)}` : "/api/register", { cache: "no-store" }).then((response) => response.json())
        .then((data: { documents?: Document[]; invited?: boolean; beta?: boolean; free?: boolean; optionalNumber?: boolean; note?: string; error?: string }) => {
          if (!active) return;
          const next = data.documents ?? [];
          setDocuments((current) => {
            if (current && current.map((item) => item.id).join() !== next.map((item) => item.id).join()) setAccepted((was) => { if (was) setAcceptCleared(true); return false; });
            return next;
          });
          setInvite(data.invited ? { invited: true, beta: Boolean(data.beta), free: Boolean(data.free), optionalNumber: Boolean(data.optionalNumber), note: data.note ?? "" } : null);
          setInviteError(data.error ?? "");
        }).catch(() => { if (active) setDocuments([]); });
    }, lookupEmail ? 400 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [lookupEmail]);

  const orgNumber = details.organizationNumber;
  const companyName = details.name;
  const soleTrader = details.companyType === "soleTrader";
  const numberOk = normalizePartyNumber(orgNumber, details.companyType) !== null;
  const showAddress = addressOpen || Boolean(details.address || details.postalCode || details.city);
  const company = () => ({ companyType: details.companyType, organizationNumber: orgNumber, companyName, address: details.address, postalCode: details.postalCode, city: details.city, phone, accepted: (documents ?? []).map(({ id, contentHash }) => ({ id, contentHash })), newsletter });
  const post = async (payload: Record<string, unknown>) => {
    const response = await fetch("/api/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error((data as { error?: string }).error || "Kontot kunde inte skapas.");
    return data as { email?: string };
  };
  // A beta tester may leave the number and the name empty (2026-12-02, while that beta rule is on); the server decides from the
  // invitation, this only lets the button on.
  const optional = Boolean(invite?.optionalNumber);
  const companyReady = (numberOk || (optional && !orgNumber.trim())) && (companyName.trim().length >= 2 || (optional && !companyName.trim())) && accepted;
  // What is still missing, in the order of the form (granskningen 2026-12-23: the button was only grey).
  const numberName = soleTrader ? "personnummer" : "organisationsnummer";
  const companyMissing = [
    ...(numberOk || (optional && !orgNumber.trim()) ? [] : [orgNumber.trim() ? `rätt ${numberName}` : numberName]),
    ...(companyName.trim().length >= 2 || (optional && !companyName.trim()) ? [] : ["företagets namn"]),
    ...(accepted ? [] : ["att du godkänner villkoren"]),
  ];
  const personMissing = [...(name.trim() ? [] : ["ditt namn"]), ...(email.trim() ? [] : ["e-post"]), ...(password.length >= 12 ? [] : ["lösenord med minst 12 tecken"])];
  const listed = (items: readonly string[]) => items.length > 1 ? `${items.slice(0, -1).join(", ")} och ${items.at(-1)}` : items[0] ?? "";
  // Only invited addresses while new accounts are closed: Google is offered once the invited address is typed (the server checks
  // Google's own address again).
  const inviteMissing = inviteOnly && !invite?.invited ? "Skriv e-postadressen som inbjudan skickades till under Du." : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("email"); setError("");
    try { const result = await post({ mode: "email", ...company(), name, email, password }); setDone(result.email ?? email); }
    catch (cause) { setError((cause as Error).message); } finally { setBusy(null); }
  };
  const withGoogle = async () => {
    setBusy("google"); setError("");
    try { await post({ mode: "google", ...company(), ...(typedEmail ? { email: typedEmail } : {}) }); await signIn("google", { callbackUrl: "/?view=setup" }); }
    catch (cause) { setError((cause as Error).message); setBusy(null); }
  };

  if (done) return <Alert className="border-emerald-200 bg-emerald-50/80 text-emerald-950" data-testid="register-done">
    <CheckCircle2 className="size-4" />
    <AlertTitle>Kontot är skapat</AlertTitle>
    <AlertDescription className="space-y-2">
      <p>Vi har skickat en länk till {done}. Öppna den för att bekräfta adressen, och logga sedan in.</p>
      <Link href="/login" className="font-medium underline underline-offset-4">Till inloggningen</Link>
    </AlertDescription>
  </Alert>;

  // method="post": a submit before the script runs keeps the password out of the address (granskningen 2026-10-20, S1).
  return <form method="post" onSubmit={(event) => void submit(event)} className="space-y-5" data-testid="register-form">
    {/* Trattmätning (2026-10-07): the cookie box waits for an answer here; counted as "Skapa konto" only after "Tillåt statistik". */}
    <ConsentGate />
    {FunnelBeacon ? <FunnelBeacon step="register" /> : null}
    {error ? <Alert variant="destructive"><AlertTitle>Kontot kunde inte skapas</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}
    <fieldset className="space-y-3">
      <legend className="flex items-center gap-2 text-sm font-semibold"><Building2 className="size-4 text-primary" />Företaget</legend>
      <CompanyDetailsFields idPrefix="register-company" groups={showAddress ? ["company", "address"] : ["company"]} value={details} onChange={setDetails} lookupEndpoint="/api/register/lookup" autoLookup={!soleTrader} addressSearch={false} className="sm:grid-cols-1" />
      {showAddress ? null : <button type="button" className="text-xs font-medium text-primary underline underline-offset-4" onClick={() => setAddressOpen(true)} data-testid="register-add-address">Lägg till adress (valfritt)</button>}
    </fieldset>

    {invite?.note ? <p className="rounded-lg border p-3 text-sm" data-testid={invite.beta ? "register-beta-note" : "register-invite-note"}>{invite.note}</p> : null}
    {inviteError ? <p role="alert" className="text-sm text-destructive" data-testid="register-beta-error">{inviteError}</p> : null}
    <CheckboxRow rowTestId="register-accept" variant="card" checked={accepted} onCheckedChange={(value) => { setAccepted(value === true); if (value === true) setAcceptCleared(false); }} label={<>Jag har läst och godkänner {documents === null ? "villkoren" : documents.length ? documents.map((document, index) => <span key={document.id}>{index ? (index === documents.length - 1 ? " och " : ", ") : ""}<a href={document.href} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-4">{document.label ?? document.title.toLowerCase()}</a></span>) : "villkoren"}{documents?.length ? <span className="text-muted-foreground" data-testid="register-terms-new-tab"> (öppnas i ny flik)</span> : null}.</>} />
    {acceptCleared && !accepted ? <p role="status" className="-mt-2 text-sm text-muted-foreground" data-testid="register-accept-cleared">Villkoren ändrades när du skrev e-postadressen. Läs dem och kryssa i rutan igen.</p> : null}
    <CheckboxRow variant="card" checked={newsletter} onCheckedChange={(value) => setNewsletter(value === true)} label="Ja, skicka nyheter om Workflow till min e-post" descriptionClassName="text-xs" description="Ändringar och förbättringar. Går att ändra under Mina inställningar." />

    {googleEnabled ? <>
      <Button type="button" variant="outline" className="w-full" disabled={!companyReady || Boolean(busy)} disabledReason={inviteMissing ?? (companyMissing.length ? `Fyll i först: ${listed(companyMissing)}.` : null)} onClick={() => void withGoogle()} data-testid="register-google">
        {busy === "google" ? <LoaderCircle className="animate-spin" /> : null}Skapa konto med Google
      </Button>
      <p className="text-center text-xs text-muted-foreground">eller med e-post och lösenord</p>
    </> : null}

    <fieldset className="space-y-3">
      <legend className="flex items-center gap-2 text-sm font-semibold"><Mail className="size-4 text-primary" />Du</legend>
      <div className="space-y-2"><Label htmlFor="register-name">Ditt namn</Label><Input id="register-name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required /></div>
      <div className="space-y-2"><Label htmlFor="register-email">E-post</Label><Input id="register-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></div>
      <div className="space-y-2"><Label htmlFor="register-phone">Telefon (valfritt)</Label><Input id="register-phone" type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} /></div>
      <div className="space-y-2"><Label htmlFor="register-password">Lösenord</Label><Input id="register-password" type="password" autoComplete="new-password" minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} required /><p className="text-xs text-muted-foreground">Minst 12 tecken.</p></div>
    </fieldset>
    <Button type="submit" className="w-full" disabled={!companyReady || Boolean(busy)} aria-describedby="register-missing" data-testid="register-submit">{busy === "email" ? <LoaderCircle className="animate-spin" /> : null}Skapa konto</Button>
    {companyMissing.length || personMissing.length ? <p id="register-missing" role="status" className="-mt-2 text-sm text-muted-foreground" data-testid="register-missing">Det här saknas: {listed([...companyMissing, ...personMissing])}.</p> : null}
    {/* A new company starts in Cloud (2026-11-20); the Local note of 2026-11-01 is gone with the Local start. */}
    {invite?.free ? null : RegisterPriceNote ? <RegisterPriceNote /> : null}
    <p className="text-center text-xs text-muted-foreground">Har du redan ett konto? <Link href="/login" className="font-medium text-primary underline underline-offset-4">Logga in</Link></p>
  </form>;
}
