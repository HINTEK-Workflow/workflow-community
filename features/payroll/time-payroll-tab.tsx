"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { CalendarClock, FileSpreadsheet, FileUp, History, Receipt, type LucideIcon } from "lucide-react";
import { NativePage } from "@/components/native";
import { useNativeTopBar } from "@/components/native/top-bar";
import { ListSplit } from "@/components/list-split";
import { HubCards, PageHeader } from "@/components/page-shell";
import { PayrollExportPanel, PayrollSettingsPanel, type BasisAnswer, type PayrollOverview } from "@/features/payroll/payroll-panel";
import { PayrollPreview } from "@/features/payroll/payroll-preview";
import { InPageTabs } from "@/features/workflow/in-page-tabs";
import { useDetailLevel, useNativeMode } from "@/features/workflow/use-detail-level";
import { connectionProviders } from "@/lib/integrations/key-catalog";
import { announce } from "@/lib/workflow/toast";
import { PAYROLL_PART_LABEL, payrollPartHref, payrollPartOf, payrollPartsFor, payrollRowInPart, type PayrollPart } from "@/lib/workflow/time-tabs";
import { usePageParts } from "@/lib/workflow/use-page-parts";
import { PartLoading } from "@/features/kfid/view-loading";

// Tid is on the first page's way; the key card's code comes when the tab is drawn (tests/mobile-load.test.ts).
const IntegrationKeys = dynamic(() => import("@/features/integrations/integration-keys").then((module) => module.IntegrationKeys), { loading: PartLoading });

/**
 * Tid → Lön och export (2026-11-01, beslut 13): the export for those who may export (admins and the Teamet right), and for
 * admins the settings that were on Kopplingar – system, codes, time types, templates, employee numbers – and, since 2026-11-03,
 * the payroll system's own key right here, beside the connection it belongs to ("varje nyckel vid sin koppling"). Since 2026-11-20 no
 * new key is offered (SFTP and API are hidden until built); the card shows only a key saved earlier, so it can be removed. The server
 * checks every call (lib/payroll/server.ts) and the export's stops stay there.
 */
const keyCardOf = (integrations: boolean, notify: (text: string, error?: boolean) => void) => integrations
  ? <IntegrationKeys notify={notify} part="external" inGrid providers={connectionProviders("payroll")} title="Lönesystemets nyckel" description="En nyckel till ert lönesystem som sparats tidigare. Den används inte och kan tas bort." /> : null;
const importCard = (integrations: boolean) => integrations
  ? <HubCards area="admin" items={[{ href: "/?view=import", title: "Import av frånvaro", description: "Frånvaro och anställningsnummer från lönesystemet.", icon: FileUp, testId: "payroll-link-import" }]} /> : null;

/**
 * Lön och export's content, the same component under Tid and under Inställningar → Kopplingar (2026-11-02): one place for the
 * logic, two ways in. `admin`: the settings and the key; `integrations`: the installation has the connections (Cloud).
 */
export function PayrollParts({ admin, integrations, inSettings = false, notify = announce }: { admin: boolean; integrations: boolean; /** Under Kopplingar nothing leads away from the settings menu (2026-12-14). */ inSettings?: boolean; notify?: (text: string, error?: boolean) => void }) {
  return <>
    <PayrollExportPanel />
    {/* The connection's card and the payroll system's key side by side (2026-11-12: the key cards' 50/50 grid). */}
    {admin ? <PayrollSettingsPanel keyCard={keyCardOf(integrations, notify)} /> : null}
    {inSettings ? null : importCard(integrations)}
  </>;
}

const PART_ICON: Record<PayrollPart, LucideIcon> = { export: Receipt, typer: CalendarClock, mallar: FileSpreadsheet, historik: History };

export function TimePayrollTab({ admin, integrations, personId = "" }: { admin: boolean; integrations: boolean; /** Whose choice of Förhandsvisning beside the lists this is. */ personId?: string }) {
  const native = useNativeMode();
  useNativeTopBar(native ? { title: "Lön och export", back: { label: "Tid" } } : null);
  const level = useDetailLevel();
  const params = useSearchParams();
  const offered = payrollPartsFor({ admin, level });
  const current = payrollPartOf(params.get("part"), offered);
  const { panel, round, select, isOpened } = usePageParts<PayrollPart>({ current, hrefOf: payrollPartHref });
  // Förhandsvisning (2026-12-21, as Teamet): beside Löneunderlag once it is shown, Exportmallar and Historik. Tidstyper och frånvaro
  // are settings with nothing more to show. What the pane draws is what the lists were given, never a read of its own.
  const [basis, setBasis] = useState<BasisAnswer | null>(null);
  const [asked, setAsked] = useState(false);
  const [overview, setOverview] = useState<PayrollOverview | null>(null);
  // Once shown the list stays beside its pane, also while a new period is chosen: otherwise the page would jump at every choice.
  const keepBasis = (next: BasisAnswer | null) => { setBasis(next); if (next) setAsked(true); };
  // An empty Historik has nothing to show and no filter row with the switch, so no empty pane stands beside it.
  const listed = current === "export" ? asked : current === "historik" ? overview?.runs.length !== 0 : current !== "typer";
  if (native) return <NativePage testId="native-time-payroll-screen"><div className="space-y-4 px-4 pb-4"><PayrollParts admin={admin} integrations={integrations} /></div></NativePage>;
  return <ListSplit list="payroll" listAway={!listed} paneOnly personId={personId} accepts={(href) => payrollRowInPart(href, current)}
    pane={(open) => <PayrollPreview open={open} basis={basis} overview={overview} />}><div className="space-y-6" data-testid="time-payroll-tab">
    <PageHeader title="Tid" description="Löneunderlag, fil till lönesystemet och inställningarna för lön." />
    {/* Löneunderlag och export first (2026-12-14): an ordinary export needs no scrolling past the settings. */}
    {offered.length > 1 ? <InPageTabs label="Lön och export" tabs={offered.map((key) => ({ key, label: PAYROLL_PART_LABEL[key], icon: PART_ICON[key] }))} current={current} onSelect={(part) => void select(part)} idBase="payroll" testId="payroll-tabs" tabTestId={(part) => `payroll-tab-${part}`} /> : null}
    <div ref={panel} {...(offered.length > 1 ? { role: "tabpanel", id: "payroll-panel", "aria-label": PAYROLL_PART_LABEL[current] } : {})} data-part={current}>
      <div key={round}>
        <div hidden={current !== "export"} className="space-y-6">
          <PayrollExportPanel refresh={current === "export"} basisState={[basis, keepBasis]} />
          {admin ? null : importCard(integrations)}
        </div>
        {admin && offered.some((part) => part !== "export" && isOpened(part)) ? <PayrollSettingsPanel show={current} keyCard={keyCardOf(integrations, announce)} more={importCard(integrations)} onRead={setOverview} /> : null}
      </div>
    </div>
  </div></ListSplit>;
}
