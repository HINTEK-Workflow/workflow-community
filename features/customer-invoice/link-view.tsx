"use client";

import { useState } from "react";
import { NotebookText, ReceiptText } from "lucide-react";
import { PageHeader } from "@/components/page-shell";
import { DownloadButton } from "@/components/ui/download-button";
import { Panel } from "@/features/kfid/ui";
import { saveResponse } from "@/lib/download";
import { signedSek, type PublicInvoicePage } from "@/lib/customer-invoice/model";

/**
 * Kundens sida för en faktura med personnummer (2026-11-04), without an account: what the invoice says and the PDF, which holds the
 * personal number. Only the allow-listed view reaches this page, and the number never does.
 */
const STATE_TEXT: Record<Exclude<PublicInvoicePage["state"], "open">, string> = {
  expired: "Länken har slutat gälla. Kontakta företaget för en ny.",
  revoked: "Länken har ersatts. Använd den senaste länken eller kontakta företaget.",
  limited: "För många försök. Vänta en stund och försök igen.",
};

export function CustomerInvoiceLinkView({ token, initial }: { token: string; initial: PublicInvoicePage }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { invoice } = initial;
  const download = async () => {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/customer-invoice-link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
      if (!response.ok) throw new Error(((await response.json().catch(() => null)) as { error?: string } | null)?.error || "Det gick inte att hämta fakturan.");
      await saveResponse(response, "faktura.pdf");
    } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  };
  // Only an invoice that is still to be paid asks for money (#34): a paid or credited one shows its amount and why nothing is due.
  const status = invoice?.status ?? "due";
  const due = status === "due";
  const amountLabel = status === "credit" ? "Krediterat belopp" : due ? "Att betala" : "Fakturans belopp";
  const facts: [string, string][] = invoice ? [
    ["Avser", invoice.title], ["Fakturadatum", invoice.issuedOn],
    ...(invoice.dueOn && due ? [["Förfallodatum", invoice.dueOn] as [string, string]] : []),
    ...(status === "paid" && invoice.paidOn ? [["Betald", invoice.paidOn] as [string, string]] : []),
    [amountLabel, `${signedSek(invoice.toPay)} kr`],
    ...invoice.payment.map((way): [string, string] => [way.label, way.value]),
    ...(invoice.reference && due ? [[invoice.ocr ? "OCR-nummer" : "Ange vid betalning", invoice.reference] as [string, string]] : []),
  ] : [];
  const statusText = status === "paid" ? `Fakturan är betald${invoice?.paidOn ? ` ${invoice.paidOn}` : ""}. Det finns inget att betala.`
    : status === "credited" ? "Fakturan är krediterad. Det finns inget att betala."
      : status === "credit" ? "Det här är en kreditfaktura. Den ska inte betalas." : "";
  return <main className="mx-auto w-full max-w-4xl space-y-5 px-4 py-8 pb-28 sm:px-8 sm:py-10 sm:pb-28" data-testid="customer-invoice" data-state={initial.state}>
    <PageHeader className="mb-0" icon={ReceiptText} title={invoice ? `${invoice.credit ? "Kreditfaktura" : "Faktura"} ${invoice.label}` : "Faktura"} description={initial.company || undefined} />
    {initial.state !== "open" ? <p role="status" className="notice text-sm" data-testid="customer-invoice-state">{STATE_TEXT[initial.state]}</p> : null}
    {invoice && statusText ? <p role="status" className="notice text-sm" data-testid="customer-invoice-status" data-status={status}>{statusText}</p> : null}
    {invoice ? <>
      {/* In a card like the customer's quote page (features/quotes/customer-quote.tsx), the PDF under it. */}
      <Panel icon={NotebookText} title="Uppgifter">
        <dl className="grid gap-x-5 gap-y-1.5 text-sm sm:grid-cols-2" data-testid="customer-invoice-facts">
          {facts.map(([label, value]) => <div key={label} className="flex min-w-0 flex-wrap gap-x-1.5"><dt className="text-muted-foreground">{label}:</dt><dd className="min-w-0 font-medium break-words">{value}</dd></div>)}
        </dl>
      </Panel>
      <div className="flex flex-wrap items-center gap-3"><DownloadButton type="button" busy={busy} onClick={() => void download()} data-testid="customer-invoice-download">PDF</DownloadButton></div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </> : null}
  </main>;
}
