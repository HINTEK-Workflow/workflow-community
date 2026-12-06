"use client";

import { useCallback, useRef, useState } from "react";
import { PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { maintenanceGet, maintenancePost } from "@/features/maintenance/maintenance-api";
import { DialogActions, Field, Modal, Panel, RowsSkeleton } from "@/features/kfid/ui";
import { useLoadEffect } from "@/lib/use-load-effect";
import { announce } from "@/lib/workflow/toast";
import { quantityText } from "@/lib/maintenance/model";
import { unanswered, type OrderArticleView } from "@/lib/maintenance/plan-articles";
import { formatSwedish } from "@/lib/swedish-time";

/**
 * Förrådsartiklar på arbetsordern (ärende #25, 2026-12-04): what the underhållsplan suggests (for example 3 st Luftfilter) and
 * how many were actually used. Workflow asks "Hur många användes?" when the time is stopped on the order, and at the latest at
 * Färdigställ. 0 is an answer; the answer is drawn from the store once, on this order (lib/maintenance/plan-articles-server.ts).
 * Cloud with Underhåll only; nothing is drawn when the order has no suggested articles.
 */
type Articles = { articles: OrderArticleView[]; canAnswer: boolean };
const read = (workOrderId: string) => maintenanceGet<Articles>(`part=order_articles&id=${encodeURIComponent(workOrderId)}`);

export function WorkOrderArticlesPanel({ workOrderId, refreshKey, onAnswered }: { workOrderId: string; /** Read again when the order's version changes. */ refreshKey?: number; onAnswered?: () => void }) {
  const [data, setData] = useState<Articles | null>(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false);
  const load = useCallback(async () => {
    try { setData(await read(workOrderId)); setFailed(false); } catch { setFailed(true); }
  }, [workOrderId, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useLoadEffect(load);
  if (failed || (data && !data.articles.length)) return null;
  const open = data ? unanswered(data.articles) : [];
  return <Panel icon={PackageCheck} area="work-order" title="Förrådsartiklar" description="Underhållsplanen föreslår de här artiklarna. Ange hur många som användes, så dras de från förrådet."
    actions={data?.canAnswer && open.length ? <Button type="button" size="sm" variant="outline" onClick={() => setAsking(true)} data-testid="order-articles-answer"><PackageCheck />Ange använt</Button> : null}>
    <div data-testid="order-articles">
      {!data ? <RowsSkeleton rows={1} dense label="Hämtar förrådsartiklarna…" />
        : <ul className="-mx-4 divide-y border-y text-sm">{data.articles.map((row) => <li key={row.id} className="flex flex-wrap items-center gap-2 px-5 py-2" data-testid="order-article">
          <span className="min-w-0 flex-1"><span className="block [overflow-wrap:anywhere]">{row.name}</span>
            <span className="block text-xs text-muted-foreground">Föreslaget {quantityText(row.suggested)} {row.unit}</span></span>
          <span className="text-xs" data-testid="order-article-used">{row.used === null ? <span className="text-amber-800 dark:text-amber-200">Inte angivet</span>
            : `Använt ${quantityText(row.used)} ${row.unit}${row.answeredByName ? ` · ${row.answeredByName}` : ""}${row.answeredAt ? `, ${formatSwedish(row.answeredAt, { dateStyle: "short" })}` : ""}`}</span>
        </li>)}</ul>}
    </div>
    {asking && data ? <ArticlesDialog workOrderId={workOrderId} rows={open} onClose={() => setAsking(false)} onDone={async () => { setAsking(false); await load(); onAnswered?.(); }} /> : null}
  </Panel>;
}

/**
 * "Hur många användes?" when the time is stopped and before Färdigställ: `ask()` resolves true when nothing is left to answer (or
 * the person may not answer – the server then says what is missing), true after the answers are saved, false when the person
 * closes the question.
 */
export function useArticlesQuestion(onAnswered?: () => void) {
  const [state, setState] = useState<{ workOrderId: string; rows: OrderArticleView[]; reason: "time" | "complete" } | null>(null);
  const resolver = useRef<((value: boolean) => void) | null>(null);
  const finish = (value: boolean) => { resolver.current?.(value); resolver.current = null; setState(null); };
  const ask = useCallback(async (workOrderId: string, reason: "time" | "complete") => {
    let data: Articles;
    try { data = await read(workOrderId); } catch { return true; }
    const open = unanswered(data.articles);
    if (!open.length || !data.canAnswer) return true;
    return new Promise<boolean>((resolve) => { resolver.current = resolve; setState({ workOrderId, rows: open, reason }); });
  }, []);
  const element = state ? <ArticlesDialog workOrderId={state.workOrderId} rows={state.rows} reason={state.reason} onClose={() => finish(false)}
    onDone={async () => { finish(true); onAnswered?.(); }} /> : null;
  return { ask, element };
}

/** The question itself: one row per article, the suggestion filled in, the store place to take it from. */
function ArticlesDialog({ workOrderId, rows, reason = "time", onClose, onDone }: { workOrderId: string; rows: OrderArticleView[]; reason?: "time" | "complete"; onClose: () => void; onDone: () => Promise<void> }) {
  const [answers, setAnswers] = useState(() => Object.fromEntries(rows.map((row) => [row.id, { used: quantityText(row.suggested), locationId: row.locationId && row.places.some((place) => place.id === row.locationId) ? row.locationId : row.places[0]?.id ?? "" }])));
  const [busy, setBusy] = useState(false);
  const set = (id: string, change: Partial<{ used: string; locationId: string }>) => setAnswers((current) => ({ ...current, [id]: { ...current[id], ...change } }));
  const save = async () => {
    setBusy(true);
    try {
      const done = await maintenancePost<{ recorded: string[] }>({ action: "answer_articles", workOrderId, answers: rows.map((row) => ({ id: row.id, used: answers[row.id].used, locationId: answers[row.id].locationId || null })) });
      announce(done.recorded.length ? `Sparat: ${done.recorded.join(", ")}.` : "Sparat.");
      await onDone();
    } catch (cause) { announce((cause as Error).message, true); } finally { setBusy(false); }
  };
  const missing = rows.some((row) => answers[row.id].used.trim() === "");
  return <Modal open onOpenChange={(next) => { if (!next) onClose(); }} title="Hur många användes?" size="form">
    <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void save(); }} data-testid="order-articles-form">
      <p className="text-sm text-muted-foreground">{reason === "complete" ? "Ange förrådsartiklarna innan du färdigställer arbetsordern." : "Ange hur många av förrådsartiklarna som användes."} Skriv 0 om inget användes. Det du anger dras från förrådet en gång.</p>
      {rows.map((row) => <div key={row.id} className="grid gap-3 sm:grid-cols-2" data-testid="order-article-question">
        <Field id={`order-article-used-${row.id}`} label={`${row.name} (${row.unit})`} value={answers[row.id].used} help={`Föreslaget ${quantityText(row.suggested)} ${row.unit}.`} onChange={(used) => set(row.id, { used })} />
        <Field id={`order-article-place-${row.id}`} label="Från" value={answers[row.id].locationId} options={["", ...row.places.map((place) => place.id)]}
          optionLabels={Object.fromEntries([["", row.places.length ? "Där det finns" : "Inget i förrådet"], ...row.places.map((place) => [place.id, `${place.name} (${quantityText(place.quantity)} ${row.unit})`])])}
          onChange={(locationId) => set(row.id, { locationId })} />
      </div>)}
      <DialogActions cancel={{ onClick: onClose, label: reason === "complete" ? "Avbryt" : "Senare" }} primary={{ label: "Spara", type: "submit", busy, busyLabel: "Sparar…", disabledReason: missing ? "Ange ett antal för varje artikel, 0 om inget användes." : null, testId: "order-articles-save" }} />
    </form>
  </Modal>;
}
