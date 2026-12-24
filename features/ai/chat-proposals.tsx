"use client";

import { plural } from "@/lib/plural";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, RotateCcw, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { proposalRequest } from "@/features/ai/proposal-client";
import { showFormAiDraft } from "@/features/ai/form-ai-store";
import { ALWAYS_DONE_TEXT, ChatCard } from "@/features/ai/chat-card";
import { FORM_AI_KIND } from "@/lib/ai/form-ai-text";
import { cn } from "@/lib/utils";
import { actionLineText, type ActionLine } from "@/lib/tools/field-labels";
import { AI_NAME } from "@/lib/ai/assistant-name";
import { MEMORY_PLACE } from "@/lib/ai/memory-lines";
import { swedishDayText } from "@/lib/swedish-time";

/**
 * Förslag från chatten (2026-10-09, AI-beslut 1 och 4): Workflow AI's proposals under its answer. Nothing is
 * saved until the person clicks Godkänn (#62, 2026-12-09: one word everywhere, also for agents); the server then carries
 * it out with the ordinary tool in the person's own session, and Ångra takes it back while nobody has changed it since. Avvisa
 * records that it was not wanted. A change shows each field in Workflow's own words, before → after, and says so when it removes
 * something.
 */
export type ChatProposal = { id: string; kind: string; status: string; payload: unknown; result?: unknown };
type Row = Record<string, unknown>;

const TITLES: Record<string, string> = {
  WORK_ORDER: "Ny arbetsorder", WORK_ORDER_FILL: "Fyll i arbetsordern", TIME_ENTRY: "Tidpost", PROJECT_PLANNING: "Planering",
  QUOTE: "Offertutkast", RISK_HAZARDS: "Faror och skyddsåtgärder", PLACE_NAMEPLATE: "Märkskylt till objektet", POST_DRAFT: "Utkast till inlägg", AGENT_MISSION: "Ny agent", ACTION: "Ändring i Workflow", FORM_DRAFT: "Nytt formulär",
  // Steg 5 (2026-12-13): a line to remember and a notice to a colleague; both only by Godkänn, never Tillåt alltid.
  MEMORY: "Rad i minnet", NOTICE: "Notis till en kollega",
};
const APPLIED_TEXT: Record<string, string> = {
  WORK_ORDER: "Arbetsordern är sparad som Planerad, utan ansvarig.", WORK_ORDER_FILL: "Arbetsordern är ifylld.", TIME_ENTRY: "Tiden är registrerad.", PROJECT_PLANNING: "Planeringen är skapad.",
  QUOTE: "Offertutkastet är skapat. Du skickar det själv från Offerter.", RISK_HAZARDS: "Farorna är inlagda. Bedöm sannolikhet, konsekvens och kvarvarande risk själv.",
  PLACE_NAMEPLATE: "Uppgifterna är inlagda på objektet.",
  POST_DRAFT: "Utkastet är sparat under Inlägg. Inget publiceras förrän du gör det själv.", AGENT_MISSION: "Agenten ligger under Agenter.",
  FORM_DRAFT: "Utkastet är sparat. Granska det i formulärbyggaren och publicera när du är klar.",
  MEMORY: `Sparat i minnet. Du ser och ändrar det under ${MEMORY_PLACE}.`, NOTICE: "Notisen är skickad. Den visas i kollegans klocka i Workflow.",
};
/** What Godkänn does, for the kinds that save nothing in Workflow's records. */
const PENDING_TEXT: Record<string, string> = {
  MEMORY: "Inget sparas i minnet förrän du klickar på Godkänn. Raden läggs sist; det som redan står där ändras inte.",
  NOTICE: "Inget skickas förrän du klickar på Godkänn. Notisen visas i kollegans klocka i Workflow, med ditt namn – aldrig som e-post eller SMS.",
};
/** The link after Godkänn, in the words of what was made (2026-11-21). */
const OPEN_TEXT: Record<string, string> = {
  WORK_ORDER: "Öppna arbetsordern", WORK_ORDER_FILL: "Öppna arbetsordern", TIME_ENTRY: "Öppna Tid", PROJECT_PLANNING: "Öppna planeringen", QUOTE: "Öppna offerten",
  RISK_HAZARDS: "Öppna riskbedömningen", PLACE_NAMEPLATE: "Öppna platsen", POST_DRAFT: "Öppna utkast", AGENT_MISSION: "Öppna agenten", ACTION: "Öppna", FORM_DRAFT: "Öppna utkastet",
};
const dayTime = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const time = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", hour: "2-digit", minute: "2-digit" });
const when = (start: unknown, end: unknown) => { try { return `${dayTime.format(new Date(String(start)))}–${time.format(new Date(String(end)))}`; } catch { return ""; } };

/** What the proposal holds, as short lines the person can check before Godkänn. */
function lines(kind: string, payload: Row): string[] {
  if (kind === "WORK_ORDER") return [String(payload.title ?? ""), ...String(payload.description ?? "").split(/\r?\n/).filter(Boolean).slice(0, 6), ...(payload.dueDate ? [`Klart senast ${swedishDayText(String(payload.dueDate))}`] : [])];
  if (kind === "WORK_ORDER_FILL") return [
    ...(payload.executionNotes ? [`Utfört: ${String(payload.executionNotes)}`] : []),
    ...(payload.deviations ? [`Avvikelser: ${String(payload.deviations)}`] : []),
    ...((payload.materials as Row[] | undefined) ?? []).slice(0, 12).map((row) => `• ${String(row.name)}${row.quantity ? ` – ${String(row.quantity)}${row.unit ? ` ${String(row.unit)}` : ""}` : ""}`),
  ];
  if (kind === "TIME_ENTRY") return [String(payload.title ?? ""), when(payload.startedAt, payload.endedAt), ...(payload.note ? [String(payload.note)] : [])];
  if (kind === "PROJECT_PLANNING") return [
    ...((payload.activities as Row[] | undefined) ?? []).map((item) => `• ${String(item.title)} – ${when(item.startsAt, item.endsAt)}`),
    ...((payload.leftOut as string[] | undefined) ?? []).map((text) => `Inte med – ${text}`),
  ];
  if (kind === "QUOTE") {
    const quote = (payload.quote as Row | undefined) ?? {};
    const rows = (quote.lines as Row[] | undefined) ?? [];
    // Offert utan projekt (2026-12-23): the person's own rows, each shown, without prices – they are set in the quote.
    if (payload.ownLines === true) return [String(quote.title ?? ""), payload.customerName ? `Kund: ${String(payload.customerName)}` : "Ingen kund vald – välj kund i offerten.", ...rows.slice(0, 12).map((row) => `• ${String(row.name)} – ${String(row.quantity)}${row.unit ? ` ${String(row.unit)}` : ""}`), "Utan priser – sätt pris i offerten."];
    return [String(quote.title ?? ""), `${plural(rows.length, "rad", "rader")} ur projektets material${Number(payload.unpriced ?? 0) ? `, ${Number(payload.unpriced)} utan pris – sätt pris i offerten` : ""}.`];
  }
  if (kind === "RISK_HAZARDS") return ((payload.hazards as Row[] | undefined) ?? []).slice(0, 10).map((item) => `• ${String(item.hazard)} → ${String(item.measure)}`);
  if (kind === "PLACE_NAMEPLATE") return [
    String(payload.placeName ?? ""),
    ...(payload.manufacturer ? [`Fabrikat: ${String(payload.manufacturer)}`] : []),
    ...(payload.model ? [`Modell: ${String(payload.model)}`] : []),
    ...(payload.serialNumber ? [`Serienummer: ${String(payload.serialNumber)}`] : []),
    ...((payload.ratings as Row[] | undefined) ?? []).slice(0, 8).map((item) => `• ${String(item.label)}: ${String(item.value)}`),
    "Kontrollera mot skylten innan du klickar på Godkänn.",
  ];
  if (kind === "POST_DRAFT") return [String(payload.heading ?? ""), String(payload.body ?? ""), String(payload.caption ?? "")];
  if (kind === "ACTION") {
    // Godkänn-kortet (#62): the server's lines in Workflow's own words, "före → efter" where it could read the record.
    const shown = Array.isArray(payload.lines) ? (payload.lines as ActionLine[]) : [];
    return [String(payload.title ?? ""), ...shown.map((line) => `• ${actionLineText(line)}`)];
  }
  if (kind === "FORM_DRAFT") {
    // Formulär med Workflow AI (2026-11-25): the name, the sections with their fields, and what to check before publishing.
    const summary = (payload.summary as Row | undefined) ?? {};
    const sections = (summary.sections as Row[] | undefined) ?? [];
    const count = sections.length + Number(summary.moreSections ?? 0);
    const issues = Number(summary.issues ?? 0);
    return [
      String(summary.name ?? ""),
      `${plural(count, "avsnitt", "avsnitt")}, ${plural(Number(summary.fields ?? 0), "fält", "fält")}`,
      ...sections.map((section) => `• ${String(section.title)} – ${plural(Number(section.fields ?? 0), "fält", "fält")}`),
      ...(Number(summary.moreSections ?? 0) ? [`• och ${plural(Number(summary.moreSections), "avsnitt", "avsnitt")} till`] : []),
      ...(payload.note ? [String(payload.note)] : []),
      ...(issues ? [`${plural(issues, "sak", "saker")} att rätta i formulärbyggaren innan du publicerar.`] : []),
      ...(Number(summary.limitValues ?? 0) ? ["Formuläret har gränsvärden. Kontrollera att de är era egna."] : []),
    ];
  }
  if (kind === "MEMORY") return [payload.scope === "COMPANY" ? "Till företagets minne" : "Till ditt minne", `”${String(payload.text ?? "")}”`];
  if (kind === "NOTICE") return [`Till ${String(payload.recipientName ?? "en kollega")}`, `”${String(payload.text ?? "")}”`];
  if (kind === "AGENT_MISSION") {
    const draft = (payload.draft as Row | undefined) ?? {};
    return [String(draft.name ?? ""), ...((payload.summary as string[] | undefined) ?? []).slice(0, 5), ...((payload.cautions as string[] | undefined) ?? [])];
  }
  return [];
}

export function ChatProposalCards({ proposals, onNavigate, onDecided, version = 0 }: { proposals: ChatProposal[]; onNavigate?: () => void;
  /** Told when the person has approved, dismissed or undone a proposal here (a run that waits for it is then read anew). */
  onDecided?: () => void;
  /** Raised when the proposals were decided somewhere else than on their cards (Godkänn alla): the cards start again from what the server says. */
  version?: number }) {
  return <div className="mt-2 space-y-2" data-testid="chat-proposals">{proposals.map((item) => item.kind === "CARD"
    // Flerstegskortet (#69, 2026-12-11): several linked steps, one Godkänn (features/ai/chat-card.tsx).
    ? <ChatCard key={`${item.id}:${version}`} proposal={item} onNavigate={onNavigate} onDecided={onDecided} />
    : <ProposalCard key={`${item.id}:${version}`} proposal={item} onNavigate={onNavigate} onDecided={onDecided} />)}</div>;
}

function ProposalCard({ proposal, onNavigate, onDecided }: { proposal: ChatProposal; onNavigate?: () => void; onDecided?: () => void }) {
  const [state, setState] = useState({ status: proposal.status, result: (proposal.result ?? {}) as Row });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  const payload = (proposal.payload ?? {}) as Row;
  // A form proposal (2026-11-25) is saved as a draft with its own words; the chat stays open beside the builder for the next change.
  const form = proposal.kind === FORM_AI_KIND;
  const change = form && Boolean(payload.templateId);
  const applyLabel = form ? (change ? "Ändra utkastet" : "Skapa utkast") : "Godkänn";
  const removes = proposal.kind === "ACTION" && payload.removes === true;
  // Intervall ur allmän kunskap (#69, 2026-12-11): an interval the person never named is marked as Workflow AI's own proposal.
  const aiInterval = proposal.kind === "ACTION" && payload.aiInterval && typeof (payload.aiInterval as Row).note === "string" ? String((payload.aiInterval as Row).note) : "";
  const run = async (action: "apply" | "dismiss" | "undo") => {
    setBusy(true); setMessage("");
    try {
      const answer = await proposalRequest<unknown>({ action, id: proposal.id });
      const next = answer.proposal as unknown as { status: string; result?: Row } | null;
      setState({ status: next?.status ?? state.status, result: next?.result ?? state.result });
      setMessage(action === "apply" ? next?.result?.unclear === true ? "" : APPLIED_TEXT[proposal.kind] ?? "Förslaget är godkänt." : action === "undo" ? "Ångrat." : "");
      const made = next?.result ?? {};
      if (form && action === "apply" && typeof made.templateId === "string" && typeof made.url === "string") showFormAiDraft(made.templateId, made.url, (url) => router.push(url));
      onDecided?.();
    } catch (issue) {
      setMessage(issue instanceof Error ? issue.message : "Det gick inte just nu.");
    } finally { setBusy(false); }
  };
  const url = typeof state.result.url === "string" ? state.result.url : "";
  const pending = state.status === "PENDING";
  // Saved at once by the old Auto (removed in #62): an older card still says what was made, with its link and Ångra.
  const auto = state.result.auto === true;
  // Tillåt alltid (agenten steg 3, 2026-12-13): carried out during a run without Godkänn; the card says so and keeps Ångra.
  // A change in another system whose answer never came (sluttestet 2026-12-23): told on the card, and never offered again.
  const unclear = state.status === "APPLIED" && state.result.unclear === true;
  const outside = proposal.kind === "ACTION" && payload.tool === "run_connector_change";
  const always = state.result.always === true && (state.status === "APPLIED" || state.status === "UNDONE");
  const savedText = typeof state.result.message === "string" && state.result.message ? state.result.message : APPLIED_TEXT[proposal.kind];
  return <div className={cn("rounded-xl border bg-background p-3 text-sm", !pending && state.status !== "APPLIED" && "opacity-70")} data-testid="chat-proposal" data-kind={proposal.kind}>
    <p className="flex items-center gap-1.5 text-xs font-semibold text-primary"><Sparkles className="size-4" />{always ? "Utfört" : auto && state.status === "APPLIED" ? "Sparat" : "Förslag"}: {change ? "Ändring av formuläret" : TITLES[proposal.kind] ?? "Ändring"}</p>
    {auto && state.status === "APPLIED" && savedText ? <p className="mt-1 text-sm" data-testid="chat-proposal-saved">{savedText}</p> : null}
    {always ? <p className="mt-1 text-xs text-muted-foreground" data-testid="chat-proposal-always">{ALWAYS_DONE_TEXT}</p> : null}
    <ul className="mt-1.5 space-y-1 break-words text-sm leading-5">{lines(proposal.kind, payload).filter(Boolean).map((line, index) => <li key={index} className={index === 0 && !line.startsWith("•") ? "font-medium" : "text-muted-foreground"}>{line}</li>)}</ul>
    {aiInterval ? <p className="mt-1.5 text-xs font-medium" data-testid="chat-proposal-ai-interval">{pending ? aiInterval : `Intervallet var ${AI_NAME}:s förslag.`}{pending ? " Vill du ha ett annat intervall, skriv det i chatten." : ""}</p> : null}
    {pending && removes ? <p className="mt-1.5 text-[0.75rem] font-medium text-destructive" data-testid="chat-proposal-removes">Det här tas bort när du klickar på Godkänn.</p> : null}
    {pending ? <p className="mt-1.5 text-xs text-muted-foreground">{form ? `Inget sparas förrän du klickar på ${applyLabel}. ${AI_NAME} publicerar aldrig formuläret.` : PENDING_TEXT[proposal.kind] ?? "Inget sparas förrän du klickar på Godkänn."}</p> : null}
    {unclear ? <p role="status" className="mt-1.5 text-xs font-medium text-destructive" data-testid="chat-proposal-unclear">{String(state.result.message ?? "")}</p> : null}
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {pending ? <>
        <Button type="button" size="sm" disabled={busy} onClick={() => void run("apply")} data-testid="chat-proposal-apply"><Check className={busy ? "animate-pulse" : undefined} />{applyLabel}</Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void run("dismiss")} data-testid="chat-proposal-dismiss"><X />Avvisa</Button>
      </> : state.status === "APPLIED" ? <>
        {url && form && typeof state.result.templateId === "string" ? <Button type="button" size="sm" variant="outline" onClick={() => showFormAiDraft(String(state.result.templateId), url, (to) => router.push(to))} data-testid="chat-proposal-open">{OPEN_TEXT[proposal.kind]}</Button>
          : url ? <Button asChild size="sm" variant="outline"><Link href={url} onClick={onNavigate} data-testid="chat-proposal-open">{OPEN_TEXT[proposal.kind] ?? "Öppna"}</Link></Button> : null}
        {outside ? null : <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void run("undo")} data-testid="chat-proposal-undo"><RotateCcw className={busy ? "animate-pulse" : undefined} />Ångra</Button>}
      </> : <span className="text-xs text-muted-foreground">{state.status === "UNDONE" ? "Ångrat" : state.status === "REJECTED" ? "Avvisat" : "Inte längre aktuellt"}</span>}
      {message ? <span role="status" className="text-xs">{message}</span> : null}
    </div>
  </div>;
}
