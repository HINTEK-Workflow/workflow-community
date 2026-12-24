"use client";

import { useEffect, useState } from "react";
import { Coins, LoaderCircle, Save } from "lucide-react";
import { FoldRow, Panel } from "@/features/kfid/ui";
import { useConfirm } from "@/features/kfid/confirm";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { quotaKrText, weeklyQuotaOre } from "@/lib/ai/weekly-quota";
import { AI_NAME } from "@/lib/ai/assistant-name";

type Example = { label: string; model: string; inputTokens: number; outputTokens: number; providerCostOre: number; formulaCredits: number; chargedCredits: number };
type Settings = { chatMinimumCredits: number; documentMinimumCredits: number; usdSek: number; usdSekSetOn: string; provider: string; markupPercent: number; monthlyBudgetKr: number; aiSharePercent: number; weeklyQuotaMinKr: number; weeklyQuotaMaxKr: number };
type Data = {
  settings: Settings;
  providers: readonly { id: string; name: string }[];
  providerChoosable: boolean;
  limits: { usdSekMin: number; usdSekMax: number; markupMin: number; markupMax: number; budgetMax: number; shareMax: number; quotaMax: number };
  formula: { markupPercent: number; creditFloorValueOre: number; usdSek: number };
  examples: Example[];
};

const ore = (value: number) => (value < 100 ? `${value} öre` : `${(value / 100).toFixed(2).replace(".", ",")} kr`);
const decimal = (value: number) => value.toFixed(2).replace(".", ",");
const setOn = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const whole = (value: string, min: number, max: number) => Math.max(min, Math.min(max, Math.round(Number(value) || 0)));

export type AiCreditPart = "budget" | "krediter";
const TITLE: Record<AiCreditPart, string> = { budget: "Budget och kvoter", krediter: "Krediter" };
const credits = (value: number) => (value === 1 ? "1 kredit" : `${value} krediter`);

/**
 * Budget och kvoter and Krediter (2026-10-01, 2026-10-02, 2026-11-21; two parts of AI-kostnad och användning since 2026-12-14):
 * ordinary Workflow AI is included in the subscription – no credits, but every run's real cost is in the AI log – so the product owner sets
 * the month's budget (alarms at 50, 80 and 100 %) and the fair use per company (a notice at 80 %, at 100 % an alarm and the AI answers
 * paused). Credits are for the agentläge and for going on after the quota: the provider's cost plus the markup, never below the minimum.
 * The provider for Standard is Azure in Cloud and only shown. `show` is the part on the screen; the component stays while another part is
 * shown, and one Spara always sends every field, so nothing changed under the other part is lost.
 */
export function AiCreditSettingsPanel({ show, onRead }: { show: AiCreditPart | null; /** Told the saved budget, for Översikt's figures. */ onRead?: (read: { monthlyBudgetKr: number }) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [chat, setChat] = useState(1);
  const [document, setDocument] = useState(1);
  const [rate, setRate] = useState("12,00");
  const [provider, setProvider] = useState("AZURE_OPENAI");
  const [markup, setMarkup] = useState(100);
  const [budget, setBudget] = useState(500);
  const [share, setShare] = useState(10);
  const [quotaMin, setQuotaMin] = useState(2);
  const [quotaMax, setQuotaMax] = useState(50);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const load = (result: Data) => {
    setData(result); setChat(result.settings.chatMinimumCredits); setDocument(result.settings.documentMinimumCredits);
    setRate(decimal(result.settings.usdSek)); setProvider(result.settings.provider); setMarkup(result.settings.markupPercent);
    setBudget(result.settings.monthlyBudgetKr); setShare(result.settings.aiSharePercent); setQuotaMin(result.settings.weeklyQuotaMinKr); setQuotaMax(result.settings.weeklyQuotaMaxKr);
  };
  useEffect(() => {
    let active = true;
    fetch("/api/superadmin/ai-credit-settings", { cache: "no-store" }).then((response) => (response.ok ? response.json() : null)).then((result: Data | null) => { if (!active) return; if (result) load(result); else setFailed(true); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);
  const usdSek = Number(rate.replace(",", ".").replace(/\s/g, ""));
  const validRate = (limits: Data["limits"]) => Number.isFinite(usdSek) && usdSek >= limits.usdSekMin && usdSek <= limits.usdSekMax;
  const creditsChanged = ({ settings: was }: Data) => markup !== was.markupPercent || chat !== was.chatMinimumCredits || document !== was.documentMinimumCredits;
  const budgetChanged = ({ settings: was, limits }: Data) => provider !== was.provider || budget !== was.monthlyBudgetKr || share !== was.aiSharePercent
    || quotaMin !== was.weeklyQuotaMinKr || quotaMax !== was.weeklyQuotaMaxKr || !validRate(limits) || Math.round(usdSek * 100) !== Math.round(was.usdSek * 100);
  const changedFrom = (read: Data) => creditsChanged(read) || budgetChanged(read);
  const savedBudget = data?.settings.monthlyBudgetKr;
  useEffect(() => { if (savedBudget !== undefined) onRead?.({ monthlyBudgetKr: savedBudget }); }, [savedBudget, onRead]);
  // Spara-regeln (2026-12-02): changed and not saved asks "Kasta ändringarna?" before a link, a tab or Hem.
  const [confirm, confirmElement] = useConfirm();
  useUnsavedGuard(Boolean(data && changedFrom(data)) && !busy, confirm);
  if (failed && show) return <Panel icon={Coins} title={TITLE[show]}><p role="alert" className="text-sm text-destructive">Inställningarna kunde inte hämtas. Ladda om sidan.</p></Panel>;
  // Kept while another part of AI-kostnad is shown; the question about unsaved changes is still asked from here.
  if (!data || !show) return confirmElement;
  const rateValid = validRate(data.limits);
  const saved = data.settings;
  const changed = changedFrom(data);
  async function save() {
    setBusy(true); setNotice("");
    try {
      const response = await fetch("/api/superadmin/ai-credit-settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chatMinimumCredits: chat, documentMinimumCredits: document, usdSek, provider, markupPercent: markup, monthlyBudgetKr: budget, aiSharePercent: share, weeklyQuotaMinKr: quotaMin, weeklyQuotaMaxKr: quotaMax }) });
      const result = await response.json() as Data & { error?: string };
      if (!response.ok) throw new Error(result.error || "Kunde inte sparas.");
      load(result);
      setNotice("Sparat. Gäller nya AI-svar. Tidigare körningar behåller sitt pris.");
    } catch (issue) { setNotice(issue instanceof Error ? issue.message : "Kunde inte sparas."); } finally { setBusy(false); }
  }
  const formula = data.formula;
  const quotaExample = (monthlyOre: number) => quotaKrText(weeklyQuotaOre({ monthlyPriceOre: monthlyOre, settings: { aiSharePercent: share, weeklyQuotaMinKr: quotaMin, weeklyQuotaMaxKr: quotaMax } }).quotaOre);
  const providerName = data.providers.find((item) => item.id === provider)?.name ?? provider;
  const other: AiCreditPart = show === "budget" ? "krediter" : "budget";
  const otherChanged = show === "budget" ? creditsChanged(data) : budgetChanged(data);
  const saveBar = <div className="mt-4 flex flex-wrap items-center gap-3">
    <Button type="button" size="sm" disabled={busy || !changed || !rateValid} onClick={() => void save()} data-testid="ai-credit-settings-save">{busy ? <LoaderCircle className="animate-spin" /> : <Save />}Spara</Button>
    {otherChanged ? <span className="text-xs text-muted-foreground" role="status">{rateValid ? `Det du har ändrat under ${TITLE[other]} sparas också.` : `Valutakursen under ${TITLE.budget} går inte att spara.`}</span>
      : notice ? <span className="text-xs text-muted-foreground" role="status">{notice}</span> : null}
  </div>;
  if (show === "krediter") return <Panel icon={Coins} title={TITLE.krediter} description="Används i agentläget och när ett företag valt att fortsätta efter veckans kvot."><section data-testid="ai-credit-settings">
    {confirmElement}
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="field-stack">Påslag (%)
        <Input type="number" min={data.limits.markupMin} max={data.limits.markupMax} value={markup} onChange={(event) => setMarkup(whole(event.target.value, data.limits.markupMin, data.limits.markupMax))} data-testid="ai-markup" />
        <span className="text-xs font-normal text-muted-foreground">På leverantörens kostnad. 100 % betyder att kunden betalar dubbla kostnaden.</span>
      </label>
      <label className="field-stack">Lägsta uttag per chattsvar (krediter)<Input type="number" min={1} max={50} value={chat} onChange={(event) => setChat(whole(event.target.value, 1, 50))} data-testid="ai-chat-minimum" /></label>
      <label className="field-stack">Lägsta uttag per dokumentanalys och granskning (krediter)<Input type="number" min={1} max={50} value={document} onChange={(event) => setDocument(whole(event.target.value, 1, 50))} /></label>
    </div>
    {saveBar}
    <h3 className="mt-5 text-sm font-medium">Så mycket kostar vanliga svar</h3>
    <div className="thin-scroll mt-2 overflow-x-auto rounded-lg border"><table className="w-full min-w-[30rem] text-left text-xs">
      <thead className="bg-muted/50 text-muted-foreground"><tr>{["Exempel", "Leverantörens kostnad", "Enligt formeln", "Med krediter"].map((label) => <th key={label} className="px-3 py-2 font-medium">{label}</th>)}</tr></thead>
      <tbody>{data.examples.map((example) => <tr key={example.label} className="border-t"><td className="px-3 py-2">{example.label}<span className="block text-xs text-muted-foreground">{example.model}, ~{example.inputTokens + example.outputTokens} tokens</span></td><td className="px-3 py-2">{ore(example.providerCostOre)}</td><td className="px-3 py-2">{credits(example.formulaCredits)}</td><td className="px-3 py-2 font-medium">{credits(example.chargedCredits)}</td></tr>)}</tbody>
    </table></div>
    <FoldRow className="mt-4 border-t pt-2" testId="ai-credits-more" summary={<span className="text-sm font-medium">Läs mer: så räknas krediterna</span>}>
      <p className="text-xs leading-5 text-muted-foreground">Leverantörens kostnad × {decimal(formula.usdSek)} kr/USD plus {formula.markupPercent} % påslag, delat med kreditens värde {formula.creditFloorValueOre} öre och avrundat uppåt till hela krediter, men aldrig under det lägsta uttaget. En ändring av påslaget loggas. Tidigare körningar behåller sitt pris.</p>
    </FoldRow>
  </section></Panel>;
  return <Panel icon={Coins} title={TITLE.budget} description="Vad AI får kosta i månaden, och hur mycket varje företag får använda i veckan."><section data-testid="ai-credit-settings">
    {confirmElement}
    <h3 className="text-sm font-medium">Budget</h3>
    <div className="mt-2 grid gap-3 sm:grid-cols-3">
      <label className="field-stack">Månadsbudget för AI (kr)
        <Input type="number" min={0} max={data.limits.budgetMax} value={budget} onChange={(event) => setBudget(whole(event.target.value, 0, data.limits.budgetMax))} data-testid="ai-monthly-budget" />
        <span className="text-xs font-normal text-muted-foreground">Larm vid 50, 80 och 100 %. Budgeten stoppar inga svar. 0 = inga larm.</span>
      </label>
      <label className="field-stack">Valutakurs (kr per USD)
        <Input inputMode="decimal" value={rate} onChange={(event) => setRate(event.target.value)} aria-invalid={!rateValid} data-testid="ai-usd-sek" />
        <span className="text-xs font-normal text-muted-foreground">{rateValid ? `Satt ${setOn.format(new Date(`${saved.usdSekSetOn}T00:00:00Z`))}. Gäller tills du ändrar den.` : `Ange en kurs mellan ${data.limits.usdSekMin} och ${data.limits.usdSekMax} kr.`}</span>
      </label>
      {data.providerChoosable ? <label className="field-stack">Leverantör för Standard
        <select className="form-select" value={provider} onChange={(event) => setProvider(event.target.value)} data-testid="ai-provider-choice">
          {data.providers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label> : <div className="field-stack" data-testid="ai-provider-fixed">Leverantör för Standard<p className="text-sm font-normal">{providerName}</p><span className="text-xs font-normal text-muted-foreground">{AI_NAME} körs bara på Azure.</span></div>}
    </div>
    <h3 className="mt-5 text-sm font-medium">Veckokvot per företag</h3>
    <p className="mt-1 text-xs leading-5 text-muted-foreground">När kvoten är slut pausas företagets AI-svar till måndag 00:00.</p>
    <div className="mt-2 grid gap-3 sm:grid-cols-3">
      <label className="field-stack">Andel av abonnemanget till AI (%)
        <Input type="number" min={0} max={data.limits.shareMax} value={share} onChange={(event) => setShare(whole(event.target.value, 0, data.limits.shareMax))} data-testid="ai-share-percent" />
      </label>
      <label className="field-stack">Lägsta veckokvot (kr)
        <Input type="number" min={0} max={data.limits.quotaMax} value={quotaMin} onChange={(event) => setQuotaMin(whole(event.target.value, 0, data.limits.quotaMax))} data-testid="ai-quota-min" />
      </label>
      <label className="field-stack">Högsta veckokvot (kr)
        <Input type="number" min={0} max={data.limits.quotaMax} value={quotaMax} onChange={(event) => setQuotaMax(whole(event.target.value, 0, data.limits.quotaMax))} data-testid="ai-quota-max" />
      </label>
    </div>
    <p className="mt-2 text-xs text-muted-foreground" data-testid="ai-quota-example">Exempel: ett abonnemang på 149 kr i månaden ger {quotaExample(14_900)} i veckan, 499 kr ger {quotaExample(49_900)}.</p>
    {saveBar}
    <FoldRow className="mt-4 border-t pt-2" testId="ai-budget-more" summary={<span className="text-sm font-medium">Läs mer: så räknas kvoten</span>}>
      <p className="text-xs leading-5 text-muted-foreground">Kvoten är andelen av månadspriset × 12 / 52, inom lägsta och högsta. Ett företag utan pris får den lägsta. Vid 80 % ser företagets admin en varning. Vid 100 % får du en driftvarning. Har företaget valt att fortsätta med krediter pausas inget. Svar direkt ur Workflow fungerar alltid.</p>
      <p className="text-xs leading-5 text-muted-foreground" data-testid="ai-included-text">Chatten, förslagen, Skriv och Granska med AI, import och dagsammanställningen drar inga krediter, upp till företagets veckokvot. Varje körning sparas ändå med leverantörens verkliga kostnad i AI-loggen. Varningarna om budgeten går till Mottagare av driftvarningar.</p>
    </FoldRow>
  </section></Panel>;
}
