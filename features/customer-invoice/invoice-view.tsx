"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, CheckCircle2, FileDown, FilePlus2, History, ListOrdered, RotateCcw, Send, Sigma, Undo2, NotebookText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { DialogActions, Field, Modal, Panel } from "@/features/kfid/ui";
import { DialogPage } from "@/features/kfid/dialog-page";
import type { EditorMenuItem } from "@/components/editor-ribbon";
import { EditorHeader, HeaderActionNodes, type MaybeHeaderAction } from "@/features/workflow/editor-header";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { downloadExport } from "@/features/quotes/quote-export";
import { announce } from "@/lib/workflow/toast";
import { formatPrice } from "@/lib/workflow/expenses";
import { swedishDayKey } from "@/lib/swedish-time";
import { invoiceEventWord, PAID_DAY_LATER, paidDayProblem, sentToOf, signedSek, vatRowLabel, type InvoiceView } from "@/lib/customer-invoice/model";
import { INVOICE_PAGE_KEY } from "@/lib/customer-invoice/address";
import { basisHref } from "@/lib/invoice-basis/address";
import { PaymentPill } from "./invoices-list";

/**
 * En utfärdad faktura (owner's decision 2026-11-04): locked, shown as text with the buyer, the lines, the sums and its log. PDF,
 * Skicka, Markera som betald (with Ångra) and Kreditera; after a credit, a new basis to correct. The identity number is only
 * ever masked here; it stands in full on the document alone.
 */
export function InvoiceViewPage({ id, address, startSend = false, onClose, onChanged, onOpen }: { id: string;
  /** What the address carries while the invoice is open (its id, lib/customer-invoice/address.ts), so a reload opens it again. */
  address?: Readonly<Record<string, string>>;
  /** Right after issuing: the send dialog opens by itself, with the customer's address. */ startSend?: boolean; onClose: () => void; onChanged: () => void; onOpen: (id: string) => void }) {
  const router = useRouter();
  const [invoice, setInvoice] = useState<InvoiceView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<"credit" | "send" | "paid" | null>(null);
  const [reason, setReason] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [paidOn, setPaidOn] = useState("");
  const [ask, confirmDialog] = useConfirm();
  const [sendWaiting, setSendWaiting] = useState(startSend);
  const native = useNativeMode();
  if (sendWaiting && invoice) {
    setSendWaiting(false);
    if (invoice.canEdit) { setEmail(invoice.buyerEmail ?? ""); setDialog("send"); }
  }
  const load = useCallback(async () => {
    try {
      const result = await api<{ invoice: InvoiceView }>(`/api/customer-invoices?id=${encodeURIComponent(id)}`, { cache: "no-store" }, { change: false });
      setInvoice(result.invoice); setError("");
    } catch (cause) { setError((cause as Error).message); }
  }, [id]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the invoice is read when the view opens
  useEffect(() => { void load(); }, [load]);
  const post = async <T,>(body: Record<string, unknown>, done: (result: T) => void) => {
    setBusy(true); setError("");
    try {
      done(await api<T>("/api/customer-invoices", { method: "POST", body: JSON.stringify(body) }));
      setDialog(null);
      await load(); onChanged();
    } catch (cause) { setError((cause as Error).message); announce((cause as Error).message, true); } finally { setBusy(false); }
  };
  const title = invoice ? `${invoice.kind === "CREDIT" ? "Kreditfaktura" : "Faktura"} ${invoice.label}` : "Faktura";
  // On a computer and a tablet the shared editor top (EditorHeader, as the fakturaunderlag): title, status, the buttons top right
  // and at most four of them (Högst fyra knappar, 2026-11-14), the seldom used ones under Mer. No Stäng of its own (Enhetlighet,
  // 2026-12-08): the way back is the shell's, as on every detail page – the trail and the round Tillbaka, which leave the
  // invoice's address for the list. The app view keeps its screen: the title in the top bar, Stäng there, and the invoice's buttons
  // as a row under the cards.
  const page = (body: React.ReactNode, header?: { detail?: React.ReactNode; actions?: MaybeHeaderAction[]; more?: EditorMenuItem[] }) => <DialogPage open onOpenChange={(value) => { if (!value) onClose(); }} title={title} pageKey={INVOICE_PAGE_KEY} address={address} size="view" panelTitle={false} header={native ? undefined : false} guardBack={false} untracked>
    {confirmDialog}<div className="space-y-5" data-testid="invoice-view">
      {native ? null : <EditorHeader title={title} pageHeading={false} detail={header?.detail} actions={header?.actions ?? []} moreActions={header?.more} moreTestId="invoice-more" />}
      {body}
    </div>
    {native ? <DialogActions cancel={{ label: "Stäng", onClick: onClose }}>
      {header?.actions?.length || header?.more?.length ? <div className="contents" data-testid="invoice-actions">
        <HeaderActionNodes items={header.actions ?? []} />
        {(header.more ?? []).map((item) => <Button key={item.testId} type="button" variant="outline" disabled={item.disabled} onClick={item.onSelect} data-testid={item.testId}>{item.icon ? <item.icon /> : null}{item.label}</Button>)}
      </div> : null}
    </DialogActions> : null}
  </DialogPage>;
  if (!invoice) return page(error ? <p role="alert" className="text-sm text-destructive">{error}</p> : <p className="text-sm text-muted-foreground">Hämtar…</p>);
  const { content } = invoice;
  const isInvoice = invoice.kind === "INVOICE";
  const credited = Boolean(invoice.creditId);
  const undoPaid = async () => {
    const yes = await ask({ title: "Ångra betald?", message: "Fakturan blir obetald igen. Det står kvar i loggen.", confirmLabel: "Ångra betald" });
    if (yes) await post({ action: "unpaid", id }, () => announce(`${invoice.label} är obetald igen.`));
  };
  const openDialog = (next: "credit" | "send" | "paid") => {
    setError("");
    if (next === "paid") setPaidOn(swedishDayKey(new Date()));
    if (next === "send") setEmail(invoice.buyerEmail ?? "");
    setDialog(next);
  };
  const lastSent = invoice.events.find((event) => event.action === "sent");
  // The dialogs' titles name the document in words ("Skicka faktura 1", testrapport #23), and a blocked main button says
  // why in a visible line beside it (DisabledReason, as Ny planering and Nytt projekt), not only when it is tapped.
  const documentName = `${invoice.kind === "CREDIT" ? "kreditfaktura" : "faktura"} ${invoice.label}`;
  // #36: a payment day after today is refused by the server; the dialog says so at the field before it is tried, and the
  // server's own answer (another reason) stands in the dialog too, never only on the page behind it.
  const paidProblem = paidDayProblem(paidOn, swedishDayKey(new Date()));
  const paidLater = paidProblem === PAID_DAY_LATER;
  const paidReason = paidProblem || null;
  const creditReason = reason.trim() ? null : "Skriv varför fakturan krediteras.";
  const sendReason = email.trim() ? null : "Skriv en e-postadress.";
  const facts: [string, string][] = [
    ["Köpare", [content.buyer.name, content.buyer.address].filter(Boolean).join(", ")],
    ["Avser", content.title],
    ["Fakturadatum", content.issuedOn],
    ...(content.dueOn ? [["Förfallodatum", content.dueOn] as [string, string]] : []),
    ["Utfört", [content.performedFrom, content.performedOn].filter(Boolean).join(" – ")],
    ["Betalningsreferens", content.reference],
    ...(content.buyerVatNumber ? [["Köparens momsreg.nr", content.buyerVatNumber] as [string, string]] : []),
    ...(invoice.identityMasked ? [["Köparens personnummer", invoice.identityMasked] as [string, string]] : []),
    ...(content.rot?.propertyDesignation ? [["Fastighetsbeteckning", content.rot.propertyDesignation] as [string, string]] : []),
    ...(content.rot?.brfOrganizationNumber ? [["Bostadsrättsförening", `${content.rot.brfOrganizationNumber}, lgh ${content.rot.apartmentNumber}`] as [string, string]] : []),
    ...(content.creditOf ? [["Krediterar", `${content.creditOf.label}, ${content.creditOf.issuedOn}`] as [string, string], ["Orsak", content.creditOf.reason] as [string, string]] : []),
    ...(invoice.creditId ? [["Krediterad med", invoice.creditLabel] as [string, string]] : []),
    ...(invoice.paidOn ? [["Betald", invoice.paidOn] as [string, string]] : []),
    ["Skickad", lastSent ? `${swedishDayKey(new Date(lastSent.createdAt))}${sentToOf(lastSent.detail) ? ` till ${sentToOf(lastSent.detail)}` : ""}` : "Inte än"],
    ["Utfärdad av", invoice.createdByName],
  ];
  // Högst fyra knappar (2026-11-14): PDF, Skicka and Markera som betald (or Ångra betald) stay in sight; Kreditera, Nytt underlag
  // att rätta and Öppna kreditfakturan are seldom used and always live under Mer (moreActions).
  // The new basis opens at its own address (lib/invoice-basis/address.ts, 2026-12-07), over the list Fakturaunderlag.
  const correct = () => void post<{ basisId: string }>({ action: "correct", id }, (result) => { announce("Ett nytt underlag är skapat."); router.push(basisHref(result.basisId)); });
  const headerActions: MaybeHeaderAction[] = [
    { key: "pdf", node: <Button type="button" variant="outline" onClick={() => void downloadExport(`/api/customer-invoices?id=${encodeURIComponent(id)}&format=pdf`, `faktura-${invoice.label}.pdf`).catch((cause: Error) => announce(cause.message, true))} data-testid="invoice-pdf"><FileDown />PDF</Button> },
    invoice.canEdit ? { key: "send", node: <Button type="button" variant={lastSent ? "outline" : "default"} disabled={busy} onClick={() => openDialog("send")} data-testid="invoice-send"><Send />Skicka</Button> } : null,
    invoice.canEdit && isInvoice && !credited && !invoice.paidOn ? { key: "paid", node: <Button type="button" variant="outline" disabled={busy} onClick={() => openDialog("paid")} data-testid="invoice-paid"><CheckCircle2 />Markera som betald</Button> } : null,
    invoice.canEdit && isInvoice && !credited && invoice.paidOn ? { key: "unpaid", node: <Button type="button" variant="outline" disabled={busy} onClick={() => void undoPaid()} data-testid="invoice-unpaid"><Undo2 />Ångra betald</Button> } : null,
  ];
  const moreActions: EditorMenuItem[] = invoice.canEdit ? [
    ...(isInvoice && !credited ? [{ label: "Kreditera", icon: RotateCcw, disabled: busy, onSelect: () => openDialog("credit"), testId: "invoice-credit" }] : []),
    ...(isInvoice && credited ? [{ label: "Nytt underlag att rätta", icon: FilePlus2, disabled: busy, onSelect: correct, testId: "invoice-correct" }] : []),
    ...(invoice.creditId ? [{ label: `Öppna ${invoice.creditLabel}`, icon: BadgeCheck, onSelect: () => onOpen(invoice.creditId!), testId: "invoice-open-credit" }] : []),
  ] : [];
  return page(<>
    {/* While a dialog is open its own answer stands in the dialog; the page behind it says nothing then. */}
    {error && !dialog ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    {/* The payment status stands in the header on a computer (as the fakturaunderlag's status), in the card's head in the app. */}
    <Panel icon={NotebookText} title="Uppgifter" description="Fakturan är låst. Ett fel rättar du med en kreditfaktura." actions={native ? <PaymentPill state={invoice.state} /> : undefined}>
      <dl className="grid gap-x-5 gap-y-1.5 text-sm sm:grid-cols-2" data-testid="invoice-facts">
        {facts.map(([label, value]) => <div key={label} className="flex min-w-0 flex-wrap gap-x-1.5"><dt className="text-muted-foreground">{label}:</dt><dd className="min-w-0 font-medium break-words">{value}</dd></div>)}
      </dl>
    </Panel>
    <Panel icon={ListOrdered} title="Rader" description="Belopp exklusive moms.">
      <div className="divide-y text-sm" data-testid="invoice-lines">{content.lines.map((line) => <div key={line.id} className="flex items-baseline justify-between gap-4 py-2">
        <div className="min-w-0"><p className="break-words font-medium">{line.name}</p><p className="text-xs text-muted-foreground tabular-nums">{signedSek(line.quantity).replace(/,00$/, "")} {line.unit} · à {signedSek(line.unitPrice)} kr · moms {formatPrice(line.vatPercent)} %</p></div>
        <span className="shrink-0 tabular-nums">{signedSek(line.amount)} kr</span>
      </div>)}</div>
    </Panel>
    <Panel icon={Sigma} title="Summa" description="Beloppen som står på fakturan.">
      <dl className="divide-y text-sm" data-testid="invoice-sums">
        <Sum label="Summa exkl. moms" value={`${signedSek(content.net)} kr`} />
        {content.reverseVat ? <Sum label="Moms" value="Omvänd betalningsskyldighet" /> : content.vatRows.map((row) => <Sum key={row.percent} label={vatRowLabel(row.percent)} value={`${signedSek(row.vat)} kr`} />)}
        {content.rot ? <><Sum label="Summa inkl. moms" value={`${signedSek(content.gross)} kr`} /><Sum label="Arbetskostnad inkl. moms" value={`${signedSek(content.rot.labourInclVat)} kr`} /><Sum label="Skattereduktion ROT" value={`${signedSek(-content.rot.deduction)} kr`} /></> : null}
        <Sum label={invoice.kind === "CREDIT" ? "Krediterat belopp" : "Att betala"} value={`${signedSek(content.toPay)} kr`} strong />
      </dl>
    </Panel>
    {/* A log list starts folded (the fold rule, docs/design-standard.md); the header says how many events. */}
    <Panel icon={History} title="Logg" description="Vad som har hänt med fakturan." collapsible defaultCollapsed count={invoice.events.length} foldKey="invoice-log">
      <ul className="divide-y text-sm" data-testid="invoice-log">{invoice.events.map((event) => <li key={event.id} className="py-2"><span className="font-medium">{invoiceEventWord(event.action)}</span> {event.action === "sent" && sentToOf(event.detail) ? `till ${sentToOf(event.detail)}` : event.detail} <span className="text-xs text-muted-foreground">{swedishDayKey(new Date(event.createdAt))} · {event.actorName}</span></li>)}</ul>
    </Panel>
    <Modal open={dialog === "paid"} onOpenChange={(value) => { if (!value) setDialog(null); }} title="Markera som betald" size="compact">
      <div className="space-y-3">
        <Field id="invoice-paid-on" type="date" label="Betaldag" value={paidOn} onChange={(value) => { setPaidOn(value); setError(""); }} error={paidLater ? `${PAID_DAY_LATER} Välj i dag eller en tidigare dag.` : undefined} />
        {error ? <p role="alert" className="text-sm text-destructive" data-testid="invoice-paid-error">{error}</p> : null}
      </div>
      <DialogActions cancel={{ label: "Avbryt", onClick: () => setDialog(null) }} primary={{ label: "Markera", busy, busyLabel: "Sparar…", testId: "invoice-paid-submit", disabledReason: paidReason, describedBy: paidReason ? "invoice-paid-reason" : undefined, onClick: () => void post({ action: "paid", id, paidOn }, () => announce(`${invoice.label} är markerad som betald.`)) }}>
        <DisabledReason id="invoice-paid-reason" reason={paidReason} className="mr-auto self-center" />
      </DialogActions>
    </Modal>
    <Modal open={dialog === "credit"} onOpenChange={(value) => { if (!value) setDialog(null); }} title={`Kreditera ${documentName}`} size="compact">
      <div className="space-y-3">
        <p className="text-sm">Hela fakturan krediteras med en ny kreditfaktura med eget nummer.</p>
        {invoice.paidOn ? <p className="notice text-sm">Fakturan är betald. Pengarna betalas tillbaka utanför Workflow.</p> : null}
        {content.rot ? <p className="notice text-sm">Fakturan har ROT. Har begäran gått till Skatteverket måste den rättas där.</p> : null}
        <Field id="invoice-credit-reason" label="Varför krediteras fakturan" value={reason} onChange={setReason} multiline />
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </div>
      <DialogActions cancel={{ label: "Avbryt", onClick: () => setDialog(null) }} primary={{ label: "Skapa kreditfaktura", busy, busyLabel: "Skapar…", testId: "invoice-credit-submit", disabledReason: creditReason, describedBy: creditReason ? "invoice-credit-why" : undefined, onClick: () => void post<{ id: string; label: string }>({ action: "credit", id, reason }, (made) => announce(`Kreditfaktura ${made.label} är utfärdad.`)) }}>
        <DisabledReason id="invoice-credit-why" reason={creditReason} className="mr-auto self-center" />
      </DialogActions>
    </Modal>
    <Modal open={dialog === "send"} onOpenChange={(value) => { if (!value) setDialog(null); }} title={`Skicka ${documentName}`} size="compact">
      <div className="space-y-3">
        <Field id="invoice-send-email" type="email" label="E-post" value={email} onChange={setEmail} />
        <Field id="invoice-send-message" label="Meddelande (valfritt)" value={message} onChange={setMessage} multiline />
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </div>
      <DialogActions cancel={{ label: "Avbryt", onClick: () => setDialog(null) }} primary={{ label: "Skicka", busy, busyLabel: "Skickar…", testId: "invoice-send-submit", disabledReason: sendReason, describedBy: sendReason ? "invoice-send-reason" : undefined, onClick: () => void post<{ email: string; notice?: string }>({ action: "send", id, email: email.trim(), message: message.trim() }, (sent) => announce(sent.notice || `Skickad till ${sent.email}.`)) }}>
        <DisabledReason id="invoice-send-reason" reason={sendReason} className="mr-auto self-center" />
      </DialogActions>
    </Modal>
  </>, { detail: native ? undefined : <PaymentPill state={invoice.state} />, actions: headerActions, more: moreActions });
}

function Sum({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <div className={`flex items-baseline justify-between gap-4 py-2 ${strong ? "font-semibold" : ""}`}><dt>{label}</dt><dd className="text-right tabular-nums">{value}</dd></div>;
}
