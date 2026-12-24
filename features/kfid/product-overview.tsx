"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Building2, CreditCard, KeyRound, PlayCircle, Server, WalletCards, FileCog } from "lucide-react";
import { CardColumns } from "@/components/card-columns";
import { PageHeader, PageSkeleton } from "@/components/page-shell";
import { RowChevron } from "@/components/row-chevron";
import { Badge } from "@/components/ui/badge";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { COMPANY_PAYMENT_LABEL, COMPANY_PAYMENT_TONE, paymentSumText } from "@/lib/kfid/customer-company-list";
import { companyHref, NEW_COMPANY_DAYS, type ProductOverview } from "@/lib/kfid/product-overview";
import { formatSwedish } from "@/lib/swedish-time";
import { useLoadEffect } from "@/lib/use-load-effect";
import { api } from "./api";
import { Empty, Panel } from "./ui";

const day = (iso: string | null) => iso ? formatSwedish(iso, { dateStyle: "medium" }) : "";
const money = (value: number, currency: string) => new Intl.NumberFormat("sv-SE", { style: "currency", currency: currency || "SEK", maximumFractionDigits: 0 }).format(value);
const rowClass = "tap-card flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-sm transition-colors hover:bg-[var(--surface-hover)]";
/**
 * Where a card's subject lives in the menu (2026-12-14: inget kort leder någon annanstans – allt finns i menyn, nämn platsen i
 * text). Replaces the card-head buttons of 2026-11-02; a row that opens one company still opens it, as a list row does.
 */
const InMenu = ({ place }: { place: string }) => <p className="mt-3 text-xs text-muted-foreground" data-testid="overview-menu-place">I menyn: {place}.</p>;
const plainRow = "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-sm";

/** Produktöversikten (beslut 11, 2026-11-01): the superadmin's start page. Metadata only; the server decides who reads it. */
export function ProductOverviewPage() {
  const [data, setData] = useState<ProductOverview | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { setData(await api<ProductOverview>("/api/superadmin/product-overview", { cache: "no-store" })); }
    catch (cause) { setError((cause as Error).message); }
  }, []);
  useLoadEffect(load);
  return <div className="space-y-6" data-testid="product-overview">
    {/* Översikt, as its line in the menu (2026-12-16); the search still knows it as Produktöversikt. */}
    <PageHeader title="Översikt" description="Det som behöver din uppmärksamhet just nu." />
    {error ? <p role="alert" className="notice text-destructive">{error}</p> : null}
    {!data && !error ? <PageSkeleton title={false} panels={2} rows={3} label="Hämtar översikten…" /> : null}
    {/* What needs attention to the left, the figures to the right, each column stacked right under itself (2026-12-14). */}
    {data ? <CardColumns left={<>
        {data.paymentProblems ? <Panel icon={CreditCard} title="Betalningar att åtgärda" data-testid="overview-payments">
          {data.paymentProblems.length ? <ul className="divide-y rounded-lg border">{data.paymentProblems.map((item) => <li key={item.id}>
            <Link href={companyHref(item.id)} className={rowClass} data-testid="overview-payment-row">
              <span className="min-w-0 flex-1 basis-40 truncate font-medium">{item.name}</span>
              <span className="text-xs tabular-nums text-muted-foreground">{paymentSumText(item.ore)}{item.since ? ` · sedan ${day(item.since)}` : ""}</span>
              <Badge variant="outline" className={indicatorBadge(COMPANY_PAYMENT_TONE[item.status])}>{COMPANY_PAYMENT_LABEL[item.status]}</Badge>
              <RowChevron />
            </Link>
          </li>)}</ul> : <Empty compact title="Inga betalningsproblem" description="Alla betalningar är i ordning." />}
        </Panel> : null}
        {/* Utgångna och snart utgående (kundresa 2026-11-07, M44); renewed under Tjänster och nycklar in the menu. */}
        <Panel icon={KeyRound} title="Nycklar att förnya">
          {data.keys.length ? <ul className="divide-y rounded-lg border" data-testid="overview-keys">{data.keys.map((key) => <li key={key.id}>
            <div className={plainRow}>
              <span className="min-w-0 flex-1 basis-40 truncate font-medium">{key.name}</span>
              <span className={key.expired ? "text-xs font-medium tabular-nums text-destructive" : "text-xs tabular-nums text-muted-foreground"}>{key.expired ? `Gick ut ${day(key.expiresAt)}` : `Går ut ${day(key.expiresAt)}`}</span>
            </div>
          </li>)}</ul> : <Empty compact title="Inget att förnya" description="Ingen nyckel har gått ut eller går ut de närmaste två veckorna." />}
          <InMenu place="Tjänster och nycklar" />
        </Panel>
        <Panel icon={Server} title="Servrar och driftvarningar">
          {data.serverAlarms.length ? <ul className="space-y-2 text-sm">{data.serverAlarms.map((line) => <li key={line} className="flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="min-w-0 [overflow-wrap:anywhere]">{line}</span></li>)}</ul>
            : <Empty compact title="Inga varningar" description="Servrarna har inget att rapportera." />}
          <InMenu place="Drift och säkerhet › Driftstatus" />
        </Panel>
      </>} right={<>
        <Panel icon={Building2} title="Kundföretag">
          <dl className="mb-3 grid grid-cols-3 gap-3 text-sm">
            <div><dt className="text-xs text-muted-foreground">Totalt</dt><dd className="font-semibold tabular-nums">{data.counts.total}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Aktiva</dt><dd className="font-semibold tabular-nums">{data.counts.active}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Pausade</dt><dd className="font-semibold tabular-nums">{data.counts.paused}</dd></div>
          </dl>
          <h3 className="mb-1 text-xs font-medium text-muted-foreground">Nya senaste {NEW_COMPANY_DAYS} dagarna</h3>
          {data.newCompanies.length ? <ul className="divide-y rounded-lg border">{data.newCompanies.map((item) => <li key={item.id}>
            <Link href={companyHref(item.id)} className={rowClass}><span className="min-w-0 flex-1 basis-40 truncate font-medium">{item.name}</span><span className="text-xs tabular-nums text-muted-foreground">{day(item.createdAt)}</span><RowChevron /></Link>
          </li>)}</ul> : <Empty compact title="Inga nya företag" description={`Inget företag har skapats de senaste ${NEW_COMPANY_DAYS} dagarna.`} />}
          <InMenu place="Kundföretag" />
        </Panel>
        {/* Besök (2026-11-04): demo starts, a short figure with the way to Beteendeanalys. Visits, not people. */}
        {data.visits ? <Panel icon={PlayCircle} title="Besök" data-testid="overview-visits">
          <dl className="grid grid-cols-3 gap-3 text-sm">
            <div><dt className="text-xs text-muted-foreground">Demostarter</dt><dd className="text-xl font-semibold tabular-nums" data-testid="overview-visits-demo">{data.visits.demoStarts.toLocaleString("sv-SE")}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Startsidan</dt><dd className="text-xl font-semibold tabular-nums" data-testid="overview-visits-landing">{(data.visits.landing ?? 0).toLocaleString("sv-SE")}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Tillåter statistik</dt><dd className="text-xl font-semibold tabular-nums">{data.visits.consentRate == null ? "–" : `${data.visits.consentRate.toLocaleString("sv-SE", { maximumFractionDigits: 0 })} %`}</dd></div>
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">Senaste {data.visits.days} dagarna. Besök, inte personer; startsidan räknas bara med samtycke.</p>
          <InMenu place="Webbplats och utskick › Beteendeanalys" />
        </Panel> : null}
        {/* Azurekostnad (2026-12-11): the figures already kept; the page under AI-kostnad reads new ones. */}
        {data.azureCost ? <Panel icon={WalletCards} title="Azurekostnad" data-testid="overview-azure-cost">
          {data.azureCost.total !== null ? <dl className="grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-xs text-muted-foreground">Hittills i månaden</dt><dd className="text-xl font-semibold tabular-nums">{money(data.azureCost.total, data.azureCost.currency)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Prognos</dt><dd className="text-xl font-semibold tabular-nums">{data.azureCost.forecast === null ? "–" : money(data.azureCost.forecast, data.azureCost.currency)}</dd></div>
          </dl> : <p className="text-sm text-muted-foreground">{data.azureCost.configured ? "Ingen kostnad är läst den här månaden än." : "Azure är inte kopplat än."}</p>}
          {data.azureCost.at ? <p className="mt-2 text-xs text-muted-foreground">Läst {day(data.azureCost.at)}. Azures siffror kan släpa upp till ett dygn.</p> : null}
          {data.azureCost.newPrices ? <p className="mt-2 text-sm" data-testid="overview-azure-prices">{data.azureCost.newPrices === 1 ? "En modell har fått nytt pris." : `${data.azureCost.newPrices} modeller har fått nytt pris.`}</p> : null}
          <InMenu place="Priser › AI-kostnad och användning" />
        </Panel> : null}
        {/* PDF-mallar (2026-11-03): an upgrade changed a default under the owner's own text; only shown while something waits. */}
        {data.pdfTemplatesFlagged ? <Panel icon={FileCog} title="PDF-mallar">
          <p className="flex items-center gap-2 text-sm" data-testid="overview-pdf-templates"><Badge variant="outline" className={indicatorBadge("warning")}>{data.pdfTemplatesFlagged}</Badge>block där förvalet ändrades efter en uppdatering.</p>
          <InMenu place="PDF-mallar" />
        </Panel> : null}
      </>} /> : null}
  </div>;
}
