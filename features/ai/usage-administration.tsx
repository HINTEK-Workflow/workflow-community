"use client";

import { plural } from "@/lib/plural";
import { useCallback, useState } from "react";
import Link from "next/link";
import { AI_AGENT_LABELS, AI_SURFACE_LABELS } from "@/lib/ai/surface-labels";
import { AI_PROVIDER_LABEL } from "@/lib/ai/credit-settings";
import { formatSwedish, SWEDISH_TIME_ZONE } from "@/lib/swedish-time";
import {
  Activity,
  BarChart3,
  Building2,
  CircleCheck,
  Gauge,
  LoaderCircle,
  RefreshCw,
  WalletCards,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FoldRow, Panel } from "@/features/kfid/ui";
import { useLoadEffect } from "@/lib/use-load-effect";
import { useInstance } from "@/components/instance-provider";

type Usage = {
  days: number;
  bucket: "day" | "month";
  contentIncluded: false;
  summary: {
    runs: number; completed: number; failed: number; active: number;
    activeOrganizations: number; activeUsers: number; chargedCredits: number;
    providerCostOre: number; inputTokens: number; cachedInputTokens: number; outputTokens: number;
  };
  series: { date: string; runs: number; completed: number; failed: number; chargedCredits: number; providerCostOre: number }[];
  companies: {
    organizationId: string; name: string; isInternal: boolean; aiEnabled: boolean;
    runs: number; completed: number; failed: number; activeUsers: number;
    chargedCredits: number; providerCostOre: number; latestRunAt: string; creditBalance: number;
    /** Per model the company used (older answers from the server have none). */
    models?: { provider: string; model: string; runs: number; chargedCredits: number; providerCostOre: number }[];
  }[];
  models: { provider?: string; model: string; runs: number; chargedCredits: number; providerCostOre: number; inputTokens: number; outputTokens: number }[];
  /** Per place in Workflow (chat, tip, summary, import); older runs have no place and show their agent. */
  surfaces?: { surface: string; agentId: string; runs: number; chargedCredits: number; providerCostOre: number; inputTokens: number; cachedInputTokens: number; outputTokens: number }[];
};

/** The provider and the model, as the ledger records them (Microsoft Azure for Workflow AI in Cloud). */
const modelLabel = (item: { provider?: string; model: string }) => `${AI_PROVIDER_LABEL[item.provider ?? "OPENAI"] ?? item.provider} · ${item.model}`;

/** How much of the input the provider read from its cache, in whole percent. */
const cachedShare = (cached: number, input: number) => (input ? Math.round((cached / input) * 100) : 0);

const integer = new Intl.NumberFormat("sv-SE");
const sek = new Intl.NumberFormat("sv-SE", { style: "currency", currency: "SEK" });
const date = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeStyle: "short", timeZone: SWEDISH_TIME_ZONE });
const percent = (completed: number, failed: number) => {
  const finished = completed + failed;
  return finished ? Math.round(completed / finished * 100) : 0;
};

function Kpi({ icon, label, value, help }: { icon: React.ReactNode; label: string; value: string; help: string }) {
  return <div className="rounded-xl border bg-card p-4">
    <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">{icon}{label}</div>
    <p className="mt-3 text-2xl font-semibold tracking-tight">{value}</p>
    <p className="mt-1 text-xs text-muted-foreground">{help}</p>
  </div>;
}
/**
 * Översikt of AI-kostnad och användning (2026-12-14: "med dashboard i toppen"): the key figures first – this month's cost against
 * the budget, then answers, share of successes and companies in the chosen period – what needs something done, and the use under them.
 * The one period choice is at the top and is for everything but the month's cost. What is asked for less often stands under Läs mer.
 */
export function AiUsageAdministration({ month = null, attention = [] }: { month?: { costOre: number; budgetKr: number | null } | null; attention?: readonly { text: string; href: string; label: string }[] }) {
  const { community } = useInstance();
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Usage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/superadmin/ai-usage?days=${days}`, { cache: "no-store" });
      const result = await response.json() as Usage & { error?: string };
      if (!response.ok) throw new Error(result.error || "AI-statistiken kunde inte hämtas.");
      setData(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "AI-statistiken kunde inte hämtas.");
    } finally { setBusy(false); }
  }, [days]);
  useLoadEffect(load);

  const maxRuns = Math.max(1, ...(data?.series.map((item) => item.runs) ?? []));
  const used = month?.budgetKr ? Math.round(month.costOre / month.budgetKr) : null;
  return <>
  <Panel icon={Gauge} title="Läget just nu" description={month ? "Kostnaden gäller den här månaden. Resten gäller perioden du väljer." : "Siffrorna gäller perioden du väljer."}
    actions={<>
      <select id="ai-usage-window" aria-label="Period" className="form-select h-7 w-auto touch:h-11" value={days} onChange={(event) => setDays(Number(event.target.value))}>
        <option value={7}>7 dagar</option><option value={30}>30 dagar</option><option value={90}>90 dagar</option><option value={365}>12 månader</option>
      </select>
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void load()}>{busy ? <LoaderCircle className="animate-spin" /> : <RefreshCw />} Uppdatera</Button>
    </>}>
    {error ? <p className="mb-4 text-sm text-destructive" role="alert">{error}</p> : null}
    {!data && busy ? <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><LoaderCircle className="size-4 animate-spin" /> Hämtar AI-användning…</p> : null}
    {data ? <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="ai-cost-figures">
        {month ? <Kpi icon={<WalletCards className="size-4 text-emerald-600" />} label="Kostnad den här månaden" value={sek.format(month.costOre / 100)} help={used === null ? "Ingen budget är satt" : `${used} % av budgeten på ${integer.format(month.budgetKr ?? 0)} kr`} />
          : <Kpi icon={<WalletCards className="size-4 text-emerald-600" />} label="Kostnad" value={sek.format(data.summary.providerCostOre / 100)} help="Det leverantören tar betalt" />}
        <Kpi icon={<Activity className="size-4 text-violet-600" />} label="AI-svar" value={integer.format(data.summary.runs)} help={`${integer.format(data.summary.completed)} klara · ${integer.format(data.summary.failed)} fel`} />
        <Kpi icon={<CircleCheck className="size-4 text-violet-600" />} label="Lyckade svar" value={`${percent(data.summary.completed, data.summary.failed)} %`} help="Av avslutade svar" />
        <Kpi icon={<Building2 className="size-4 text-sky-600" />} label="Företag som använt AI" value={integer.format(data.summary.activeOrganizations)} help={plural(data.summary.activeUsers, "person", "personer", integer.format)} />
      </div>
      <section aria-labelledby="ai-cost-attention" data-testid="ai-cost-attention">
        <h3 id="ai-cost-attention" className="text-sm font-medium">Behöver åtgärd</h3>
        {attention.length ? <ul className="mt-2 divide-y rounded-lg border text-sm">{attention.map((item) => <li key={item.text} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2">
          <span className="min-w-0 flex-1 basis-60">{item.text}</span><Link href={item.href} scroll={false} data-keep-scroll="" className="shrink-0 text-primary underline underline-offset-2">{item.label}</Link>
        </li>)}</ul> : <p className="mt-1 text-sm text-muted-foreground">Inget just nu.</p>}
      </section>
    </div> : null}
  </Panel>
  {data ? <Panel icon={BarChart3} title="AI-användning" description="Samma period som ovan. Frågor och svar visas aldrig här.">
    <div className="space-y-6">
      <section aria-labelledby="ai-usage-trend">
        <div className="flex items-center justify-between gap-3"><h3 id="ai-usage-trend" className="text-sm font-medium">Körningar över tid</h3><span className="text-xs text-muted-foreground">{data.bucket === "month" ? "Per månad" : "Per dag"}</span></div>
        {data.series.length ? <div className="mt-3 flex h-36 items-end gap-1 overflow-x-auto rounded-xl border bg-muted/20 px-3 pb-3 pt-5" aria-label="Diagram över AI-körningar">
          {data.series.map((item) => <div key={item.date} className="group flex min-w-2 flex-1 flex-col items-center justify-end" title={`${formatSwedish(item.date, { dateStyle: "short" })}: ${item.runs} körningar`}>
            <div className="w-full min-w-1.5 rounded-t bg-primary/75 transition-colors group-hover:bg-primary" style={{ height: `${Math.max(4, item.runs / maxRuns * 96)}px` }} />
          </div>)}
        </div> : <p className="mt-3 rounded-xl border border-dashed p-5 text-sm text-muted-foreground">Inga AI-körningar under perioden.</p>}
      </section>

        <section aria-labelledby="ai-usage-companies" className="min-w-0">
          <h3 id="ai-usage-companies" className="text-sm font-medium">Användning per företag</h3>
          {community ? null : <p className="mt-1 text-xs text-muted-foreground">Hur mycket av veckokvoten ett företag har använt ser du på företagets sida under Kundföretag.</p>}
          <div className="mt-3 overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="bg-muted/50 text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Företag</th><th className="px-3 py-2 font-medium">Körningar</th><th className="px-3 py-2 font-medium">Användare</th><th className="px-3 py-2 font-medium">Krediter</th><th className="px-3 py-2 font-medium">Kostnad</th><th className="px-3 py-2 font-medium">Lyckade</th><th className="px-3 py-2 font-medium">Senast</th></tr></thead>
              <tbody>{data.companies.map((company) => <tr key={company.organizationId} className="border-t">
                <td className="px-3 py-3"><span className="font-medium">{company.name}</span><span className="mt-0.5 block text-[0.6875rem] text-muted-foreground">{company.isInternal ? "Internt" : "Kund"} · AI {company.aiEnabled ? "på" : "av"} · saldo {integer.format(company.creditBalance)}</span>{company.models?.length ? <span className="mt-0.5 block text-[0.6875rem] text-muted-foreground" data-testid="ai-usage-company-models">{company.models.map((item) => `${modelLabel(item)} ${integer.format(item.runs)} · ${integer.format(item.chargedCredits)} krediter · ${sek.format(item.providerCostOre / 100)}`).join(" | ")}</span> : null}</td>
                <td className="px-3 py-3">{integer.format(company.runs)}</td><td className="px-3 py-3">{integer.format(company.activeUsers)}</td><td className="px-3 py-3">{integer.format(company.chargedCredits)}</td><td className="px-3 py-3">{sek.format(company.providerCostOre / 100)}</td><td className="px-3 py-3">{percent(company.completed, company.failed)} %</td><td className="whitespace-nowrap px-3 py-3">{date.format(new Date(company.latestRunAt))}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </section>
        <FoldRow className="border-t pt-2" testId="ai-usage-more" summary={<span className="text-sm font-medium">Läs mer: modeller, ställen i Workflow, krediter och tokens</span>}>
          <dl className="grid gap-3 text-sm sm:grid-cols-3">{([
            ["Kostnad under perioden", sek.format(data.summary.providerCostOre / 100), "Det leverantören tar betalt"],
            ["Debiterade krediter", integer.format(data.summary.chargedCredits), `${integer.format(data.summary.active)} reserverade eller pågående`],
            ["Tokens", integer.format(data.summary.inputTokens + data.summary.outputTokens), `${integer.format(data.summary.cachedInputTokens)} av dem in ur cache`],
          ] as const).map(([label, value, help]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd><dd className="text-xs text-muted-foreground">{help}</dd></div>)}</dl>
          <h3 id="ai-usage-models" className="text-sm font-medium">Modeller</h3>
          <div className="space-y-2">{data.models.map((model) => <div key={`${model.provider ?? ""}:${model.model}`} className="rounded-xl border p-3 text-xs">
            <div className="flex items-center justify-between gap-3"><span className="font-medium">{modelLabel(model)}</span><span>{plural(model.runs, "körning", "körningar", integer.format)}</span></div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground"><span>{integer.format(model.chargedCredits)} krediter</span><span>{sek.format(model.providerCostOre / 100)}</span><span>{integer.format(model.inputTokens + model.outputTokens)} tokens</span></div>
          </div>)}{!data.models.length ? <p className="rounded-xl border border-dashed p-4 text-xs text-muted-foreground">Ingen modellanvändning ännu.</p> : null}</div>
          <h3 id="ai-usage-surfaces" className="text-sm font-medium">Ställen i Workflow</h3>
          <div className="space-y-2" aria-labelledby="ai-usage-surfaces">{(data.surfaces ?? []).map((item) => <div key={`${item.surface}:${item.agentId}`} className="rounded-xl border p-3 text-xs" data-testid="ai-usage-surface">
            <div className="flex items-center justify-between gap-3"><span className="font-medium">{item.surface ? AI_SURFACE_LABELS[item.surface] ?? item.surface : AI_AGENT_LABELS[item.agentId] ?? item.agentId}</span><span>{integer.format(item.runs)} körningar</span></div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground"><span>{integer.format(item.chargedCredits)} krediter</span><span>{sek.format(item.providerCostOre / 100)}</span><span>{integer.format(item.inputTokens + item.outputTokens)} tokens</span><span>{cachedShare(item.cachedInputTokens, item.inputTokens)} % ur cache</span></div>
          </div>)}{!(data.surfaces ?? []).length ? <p className="rounded-xl border border-dashed p-4 text-xs text-muted-foreground">Ingen användning ännu.</p> : null}</div>
          <p className="text-xs leading-5 text-muted-foreground">Siffrorna kommer från Workflows egen AI-logg, som inte innehåller några frågor eller svar. {community ? "Leverantörens egen faktura kan skilja sig något." : "Azures faktura kan skilja sig något. Den finns i Azure Cost Management."}</p>
        </FoldRow>
    </div>
  </Panel> : null}
  </>;
}
