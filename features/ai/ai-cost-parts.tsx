"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Coins, Gauge, SlidersHorizontal, Tags, WalletCards, type LucideIcon } from "lucide-react";
import { clientExtensions } from "@ee/client";
import { useInstance } from "@/components/instance-provider";
import { InPageTabs } from "@/features/workflow/in-page-tabs";
import type { AzureCostRead } from "@/lib/extensions/types";
import { AI_COST_PART_LABEL, aiCostPartHref, aiCostPartOf, aiCostPartsFor, type AiCostPart } from "@/lib/workflow/product-parts";
import { usePageParts } from "@/lib/workflow/use-page-parts";

const PART_ICON: Record<AiCostPart, LucideIcon> = { oversikt: Gauge, kostnad: WalletCards, modellpriser: Tags, budget: SlidersHorizontal, krediter: Coins };

/**
 * AI-kostnad och användning (2026-12-14), a part of Priser – or a page of its own where nothing is sold – in parts with an address
 * each, the same row as Tid's Lön och export (lib/workflow/product-parts.ts): Översikt first, then Kostnad, Modellpriser, Budget och
 * kvoter and Krediter. Azure's figures and the settings are read once and kept while another part is shown: Översikt is built of them.
 */
export function AiCostParts({ notify, pricing }: { notify: (text: string, error?: boolean) => void; /** Under Priser, not a page of its own. */ pricing: boolean }) {
  const { AiUsageAdministration, AzureCostAdministration, ProviderAdministration } = clientExtensions;
  const { features } = useInstance();
  const params = useSearchParams();
  const hasAzure = Boolean(AzureCostAdministration);
  const hasCredits = Boolean(ProviderAdministration) && features.credits;
  const offered = useMemo(() => aiCostPartsFor({ azure: hasAzure, credits: hasCredits }), [hasAzure, hasCredits]);
  const current = aiCostPartOf(params.get("part"), offered, params.get("section"));
  const hrefOf = (part: AiCostPart) => aiCostPartHref(part, pricing);
  const { panel, round, select } = usePageParts<AiCostPart>({ current, hrefOf });
  const [azure, setAzure] = useState<AzureCostRead | null>(null);
  const [budget, setBudget] = useState<{ monthlyBudgetKr: number } | null>(null);

  const budgetKr = budget?.monthlyBudgetKr ?? null;
  const used = azure && budgetKr ? Math.round(azure.monthOre / budgetKr) : 0;
  const attention = [
    used >= 80 ? { text: used >= 100 ? `Månadens budget för AI är slut (${used} %). Svaren fortsätter, och kostnaden också.` : `${used} % av månadens budget för AI är använd.`, part: "budget" as const } : null,
    azure?.problem ? { text: `Azurekostnaden gick inte att läsa. ${azure.problem}`, part: "kostnad" as const } : null,
    azure && !azure.configured ? { text: "Azure är inte kopplat, så Azures egen kostnad visas inte.", part: "kostnad" as const } : null,
    azure?.newPrices ? { text: azure.newPrices === 1 ? "En modell har fått ett nytt pris hos Microsoft." : `${azure.newPrices} modeller har fått nya priser hos Microsoft.`, part: "modellpriser" as const } : null,
  ].flatMap((item) => item ? [{ text: item.text, href: hrefOf(item.part), label: AI_COST_PART_LABEL[item.part] }] : []);

  return <div data-testid="ai-cost-page">
    {offered.length > 1 ? <InPageTabs inMenu label="AI-kostnad och användning" tabs={offered.map((key) => ({ key, label: AI_COST_PART_LABEL[key], icon: PART_ICON[key] }))} current={current} onSelect={(part) => void select(part)}
      idBase="ai-cost" testId="ai-cost-tabs" tabTestId={(part) => `ai-cost-tab-${part}`} /> : null}
    <div ref={panel} {...(offered.length > 1 ? { role: "tabpanel", id: "ai-cost-panel", "aria-label": AI_COST_PART_LABEL[current] } : {})} data-part={current}>
      {AiUsageAdministration ? <div hidden={current !== "oversikt"} className="space-y-6"><AiUsageAdministration month={azure ? { costOre: azure.monthOre, budgetKr } : null} attention={attention} /></div> : null}
      {AzureCostAdministration ? <AzureCostAdministration notify={notify} show={current === "kostnad" || current === "modellpriser" ? current : null} onRead={setAzure} /> : null}
      {/* Drawn anew after Kasta (`round`), so what was thrown away does not come back. */}
      {ProviderAdministration && features.credits ? <ProviderAdministration key={round} part="cost" show={current === "budget" || current === "krediter" ? current : null} onRead={setBudget} /> : null}
    </div>
  </div>;
}
