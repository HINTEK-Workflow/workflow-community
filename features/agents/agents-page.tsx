"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bot, CalendarClock, ClipboardCheck, Eye, Hand, History, ListChecks, Pause, Play, Plus, RotateCcw, Send, Settings2, ShieldCheck, Trash2, UserCheck, Users } from "lucide-react";
import { AreaIcon } from "@/components/area-icon";
import { EditorMoreMenu, type EditorMenuItem } from "@/components/editor-ribbon";
import { PageBackButton, PageHeader, PageSkeleton, usePageTrail } from "@/components/page-shell";
import { RowChevron } from "@/components/row-chevron";
import { ListPreviewPane, PreviewRows, PreviewText } from "@/components/list-preview-pane";
import { ListSplit, type ListSplitPane } from "@/components/list-split";
import { useListSplit } from "@/components/list-split-context";
import { usePreview } from "@/features/previews/register-previews";
import { useNativeTopBar } from "@/components/native";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { LIST_OPEN_COLUMN, LIST_TABLE_ROW, ListCard, ListCardGrid, ListFilterBar, ListTable, useListPrefs } from "@/components/list-filter-bar";
import { useEntryState } from "@/components/history-nav";
import { countByFilter, listSearchMatches, listSortOptions, sortListItems } from "@/lib/list-filter";
import type { WorkListScope } from "@/lib/workflow/work-list";
import {
  AGENT_LIST_FILTER_LABEL, AGENT_LIST_FILTERS, AGENT_STATUS_LABEL, AGENT_TRIGGER_LABEL, agentFilterMatches, agentListMatches,
  type AgentListFilter, type AgentListItem, type AgentListTrigger,
} from "@/lib/agents/agent-list";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { Empty, Field, FoldRow, Panel, ShowMore } from "@/features/kfid/ui";
import { AUTOSAVE_DELAY_MS, saveIndicator, type AutosaveState } from "@/lib/workflow/autosave";
import { adoptCreated, editorKey, useFirstChangeSave } from "@/lib/workflow/use-first-change-save";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";
import { StatusPill } from "@/features/integrations/status-pill";
import { recipientsText } from "@/lib/agents/chat";
import { withoutAskingText } from "@/lib/agents/agent-card";
import { formatSwedish } from "@/lib/swedish-time";
import { useLoadEffect } from "@/lib/use-load-effect";
import { cn } from "@/lib/utils";
import type { MissionCheck, MissionProblem } from "@/lib/agents/check";
import {
  missionScheduleText, FEEDBACK_CHANNELS, FEEDBACK_HELP, FEEDBACK_LABEL, POST_CHANNEL_LABEL, POST_CHANNELS, PUBLISH_LABEL, RECIPIENT_ROLE_LABEL, RECIPIENT_ROLES, RUN_STATUS_LABEL,
  TARGET_KINDS, TARGET_LABEL,
  type MissionDraft, type RecipientRole, type RunAction, type RunReport,
} from "@/lib/agents/model";
import { ownWordsFrom, type AgentTemplate } from "@/lib/agents/templates";
import { REPORT_TEMPLATES } from "@/lib/agents/report-template";
import { SOURCE_KEYS, SOURCE_LABEL, toolTitle, WRITE_TOOLS, type SourceKey } from "@/lib/agents/tool-policy";
import { AgentScheduleFields } from "./agent-schedule";
import { SYSTEM_AGENTS_HREF, SystemAgentEditor, type SystemAgentView } from "./system-agents-panel";
import { AI_NAME } from "@/lib/ai/assistant-name";

/** The table's columns from md (ListTable), as Arbetsordrar: Agent, Status, Nästa körning, Ändrad, Öppna. */
const AGENT_GRID = "@2xl:grid-cols-[minmax(0,1fr)_8rem_13rem_6rem_2.5rem]";

/** Every catalog tool that changes something, except the deny-list (2026-11-21: "så flexibelt och mycket som möjligt"). */
const ACTION_TOOLS = WRITE_TOOLS.map((name) => ({ name, title: toolTitle(name) }));
const PERIOD_LABEL: Record<NonNullable<MissionDraft["scope"]["period"]>, string> = { week: "Senaste veckan", month: "Senaste månaden", quarter: "Senaste kvartalet", year: "Senaste året" };

/**
 * Agenter (2026-11-21; ärende 62 etapp 3, 2026-12-09): a simple list built like Arbetsordrar, and a page per agent with its
 * card and run history. The page has no chat of its own – agents are made and changed from Workflow AI's ordinary chat; on the card
 * every part can also be changed directly. The examples are a choice in Ny agent; the built-in agents are settings under
 * Inställningar › Arbetssätt › Workflow AI (features/agents/system-agents-panel.tsx), and the list links there. One word: agent.
 */
type Options = { projects: { id: string; name: string }[]; rounds: { id: string; name: string }[]; connections: Record<string, { connected: boolean; publishing: boolean; name: string | null }>;
  news: boolean; ai: { ready: boolean; reason: string | null }; credits: { system: boolean; balance: number }; admin: boolean; missionCount: number; members?: { id: string; name: string }[] };
type Mission = MissionDraft & { id: string; ownerName: string; mine: boolean; status: string; pausedReason: string | null; nextRunAt: string | null; scheduleText: string; lastRunAt: string | null;
  lastOutcomeLabel: string | null; firstRunPending: boolean; cost: "rules" | "ai"; version: number; templateName: string; updatedAt?: string;
  /** Changes its runs proposed that wait for Godkänn or Avvisa (the list only). */ waiting?: number };
type Run = { id: string; trigger: string; status: string; statusLabel: string; tone: "success" | "neutral" | "warning" | "danger"; createdAt: string; read: Record<string, number>; actions: RunAction[];
  report: RunReport; feedback: Record<string, unknown>; cost: string; chargedCredits: number; message: string | null;
  /** Vem som betalar (2026-11-27): Ingår, "Krediter: n" or Företagets nyckel (lib/ai/payer.ts). */
  payerText?: string };
type Overview = { missions: Mission[]; templates: AgentTemplate[]; options: Options; system: SystemAgentView[]; demo?: boolean; me?: string };
type Preview = { read: Record<string, number>; report: RunReport; effects: { kind: string; title: string; lines: string[]; decision: string; reasons: string[]; linkText: string }[]; nothing: boolean; skip: string | null; fail: string | null;
  feedback: { title: string; summary: string; links: string[]; channels: string[] } };

const VIEW = "/?view=agents";
const missionHref = (id: string) => `${VIEW}&mission=${encodeURIComponent(id)}`;
const templateHref = (key: string) => key === "custom" ? missionHref("new") : `${missionHref("new")}&template=${encodeURIComponent(key)}`;
const WHEN = { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } as const;

export function AgentsPage({ mission, run, template }: { mission: string | null; run: string | null; template: string | null }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { setOverview(await api<Overview>("/api/agents", { cache: "no-store" })); setError(""); } catch (cause) { setError((cause as Error).message); }
  }, []);
  useLoadEffect(load);
  if (error && !overview) return <div className="space-y-4"><PageHeader title="Agenter" /><p className="notice text-destructive" role="alert">{error}</p></div>;
  if (!overview) return <div data-testid="agents-page"><PageSkeleton label="Hämtar agenterna…" panels={2} rows={3} /></div>;
  // An older address of a built-in agent (?mission=system:<id>): the same settings as under Inställningar › Arbetssätt › Workflow AI.
  if (mission?.startsWith("system:")) return <SystemAgentPage key={mission} agentId={mission.slice(7)} overview={overview} onChanged={load} />;
  if (mission) return <AgentDetail key={editorKey(mission === "new" ? null : mission, `new:${template ?? ""}`)} id={mission} templateKey={template} openRun={run} overview={overview} onChanged={load} />;
  return <AgentsList overview={overview} />;
}

const AGENT_SORTS = ["updated", "title"] as const;
const AGENT_SCOPES: readonly WorkListScope[] = ["mine", "all"];

/** Every agent as one list item. */
function listItems(overview: Overview): AgentListItem[] {
  return overview.missions.map((item) => ({ key: item.id, name: item.name, description: [item.mine ? null : item.ownerName, item.scheduleText, item.lastOutcomeLabel].filter(Boolean).join(" · "),
    href: missionHref(item.id), mine: item.mine, status: item.status === "active" ? "active" : "paused", trigger: item.schedule.kind === "event" ? "event" : "schedule", waiting: item.waiting ?? 0,
    when: item.status === "active" ? (item.nextRunAt ? `Nästa ${formatSwedish(item.nextRunAt, WHEN)}` : item.schedule.kind === "event" ? "Väntar på händelsen" : "Ingen fler körning") : "Av", updatedAt: item.updatedAt ?? null }));
}

/**
 * Agenter's start page (ärende 62 etapp 3: "en enkel lista byggd som Arbetsordrar"): the header with Ny agent; the shared filter row –
 * Mina | Alla, the status as chips with counts (På, Av, Väntar på dig, Alla last), the search, Schema eller händelse, the sort, Rader |
 * Kort; the shared table with Öppna last; "Visar X av Y". A row opens the agent's own page. A link leads to the built-in agents.
 */
function AgentsList({ overview }: { overview: Overview }) {
  const router = useRouter();
  const prefs = useListPrefs("agents", overview.me ?? "me", { sorts: AGENT_SORTS, scopes: AGENT_SCOPES, scope: "all" });
  const scope = prefs.scope ?? "all";
  const [query, setQuery] = useEntryState("agents.q", "");
  const [filter, setFilter] = useEntryState<AgentListFilter>("agents.filter", "all");
  const [trigger, setTrigger] = useEntryState<"" | AgentListTrigger>("agents.trigger", "");
  const all = useMemo(() => listItems(overview), [overview]);
  const filtered = useMemo(() => all.filter((item) => agentListMatches(item, { scope, trigger }) && listSearchMatches(query, [item.name, item.description])), [all, scope, trigger, query]);
  const counts = useMemo(() => countByFilter(filtered, AGENT_LIST_FILTERS, agentFilterMatches), [filtered]);
  const items = useMemo(() => sortListItems(filtered.filter((item) => agentFilterMatches(item, filter)), prefs.sort === "title"
    ? [{ value: (item: AgentListItem) => item.name.toLocaleLowerCase("sv-SE") }]
    : [{ value: (item: AgentListItem) => item.updatedAt, direction: "desc" as const }, { value: (item: AgentListItem) => item.name.toLocaleLowerCase("sv-SE") }]), [filtered, filter, prefs.sort]);
  const changed = (item: AgentListItem) => item.updatedAt ? formatSwedish(item.updatedAt, { day: "numeric", month: "short", year: "numeric" }) : "–";
  const badges = (item: AgentListItem) => <span className="flex flex-wrap items-center gap-1.5">
    <StatusPill tone={item.status === "active" ? "success" : "neutral"}>{AGENT_STATUS_LABEL[item.status]}</StatusPill>
    {item.mine && item.waiting ? <StatusPill tone="warning" testId="agents-row-waiting">Väntar på dig</StatusPill> : null}
  </span>;
  const filteredOut = Boolean(query || scope === "mine" || filter !== "all" || trigger);
  const examples = overview.templates.filter((item) => item.key !== "custom").slice(0, 4);
  // The app: Ny agent is the plus in the top bar, as on every list (2026-12-14).
  const native = useNativeMode();
  useNativeTopBar(native ? { title: "Agenter", add: { label: "Ny agent", onClick: () => router.push(missionHref("new")), testId: "agents-new" } } : null);
  // Lista med förhandsvisning (2026-12-15): the shared frame; the pane draws the list's own agent and reads its latest runs.
  const pane = (open: ListSplitPane) => <AgentPreview open={open} mission={overview.missions.find((item) => missionHref(item.id) === open.href) ?? null} />;
  return <ListSplit list="agents" enabled={!native} personId={overview.me ?? "me"} pane={pane}><div className="space-y-5" data-testid="agents-page" data-view={prefs.view}>
    <PageHeader title="Agenter" description="Agenter gör saker åt dig på schema eller när något händer, med dina behörigheter."
      actions={native ? undefined : <Button type="button" onClick={() => router.push(missionHref("new"))} data-testid="agents-new"><Plus aria-hidden="true" />Ny agent</Button>} />
    {overview.demo ? <p className="notice" role="status" data-testid="agents-demo">I demot ser du några påhittade agenter och körningar. Agenter går inte att köra här.</p> : null}
    <ListFilterBar testId="agents" label="Sök och filtrera agenter"
      scope={{ value: scope, scopes: AGENT_SCOPES, onChange: prefs.setScope }}
      chips={{ label: "Status", chips: AGENT_LIST_FILTERS.map((value) => ({ value, label: AGENT_LIST_FILTER_LABEL[value], count: counts[value] })), value: filter, onChange: setFilter, testId: "agents-status" }}
      search={{ label: "Sök agenter", placeholder: "Sök på namn eller beskrivning", value: query, onChange: setQuery, testId: "agents-search" }}
      extras={[
        { key: "trigger", label: "Schema eller händelse", value: trigger, onChange: (value) => setTrigger(value as "" | AgentListTrigger), testId: "agents-trigger",
          options: [{ value: "", label: "Schema och händelser" }, ...(Object.keys(AGENT_TRIGGER_LABEL) as AgentListTrigger[]).map((value) => ({ value, label: AGENT_TRIGGER_LABEL[value] }))] },
      ]}
      sort={{ value: prefs.sort, options: listSortOptions(AGENT_SORTS), onChange: prefs.setSort }}
      view={{ value: prefs.view, onChange: prefs.setView }} />
    {!items.length ? (filteredOut
      ? <div className="notice" data-testid="agents-empty">{scope === "mine" && !all.some((item) => item.mine) ? "Du har inga egna agenter ännu. Tryck Ny agent, eller välj Alla." : "Inget matchar urvalet. Ändra filter eller sökning."}</div>
      // The empty list offers Ny agent and a few examples to start from (the examples are no rows).
      : <div className="rounded-xl border bg-card" data-testid="agents-empty"><Empty title="Inga agenter ännu" description="Tryck Ny agent och beskriv vad agenten ska göra, eller börja från ett exempel.">
        <div className="flex flex-wrap justify-center gap-2" data-testid="agents-examples">{examples.map((item) => <Button key={item.key} asChild size="sm" variant="outline"><Link href={templateHref(item.key)} data-testid={`agents-template-${item.key}`}>{item.name}</Link></Button>)}</div>
      </Empty></div>)
      : prefs.view === "cards" ? <ListCardGrid testId="agents-cards">{items.map((item) => <ListCard key={item.key} testId="agents-card" href={item.href} data={{ "data-status": item.status }}
          icon={<AreaIcon area="tools" icon={Bot} />} title={item.name} subtitle={item.description || undefined} badges={badges(item)}
          facts={[{ icon: CalendarClock, label: "Nästa körning", value: item.when }, item.updatedAt ? { icon: History, label: "Ändrad", value: `Ändrad ${changed(item)}` } : null]} />)}</ListCardGrid>
      // The shared table (ärende #51): the heading row in the lists' grey, as Arbetsordrar.
      : <ListTable fluid label="Agenter" testId="agents-table" rowsTestId="agents-rows" grid={AGENT_GRID} columns={[{ label: "Agent" }, { label: "Status" }, { label: "Nästa körning" }, { label: "Ändrad" }, LIST_OPEN_COLUMN]}>
        {items.map((item) => <AgentRow key={item.key} href={item.href} status={item.status}>
          <span role="cell" className="flex min-w-0 items-center gap-3">
            <AreaIcon area="tools" icon={Bot} />
            <span className="min-w-0"><Link href={item.href} className="stretched-link block truncate font-semibold hover:text-primary" data-testid={`agents-mission-${item.key}`}>{item.name}</Link>
              <span className="block truncate text-xs text-muted-foreground">{item.description}</span></span>
          </span>
          <span role="cell" className="flex min-w-0 items-center">{badges(item)}</span>
          <span role="cell" className="truncate text-xs text-muted-foreground @max-2xl:hidden">{item.when}</span>
          <span role="cell" className="text-xs text-muted-foreground @max-2xl:hidden">{changed(item)}</span>
          <span role="cell" className="hidden justify-end @2xl:flex"><RowChevron /></span>
        </AgentRow>)}
      </ListTable>}
    {/* Visar X av Y under the list as in every list (ärende #61, 2026-12-09); every agent is read at once, so there is never a Visa fler. */}
    {items.length ? <ShowMore always shown={items.length} total={items.length} onMore={() => undefined} testId="agents-more" /> : null}
    {/* De inbyggda agenterna are the company's settings (2026-12-09): a way there for the admin who sets them. */}
    {overview.options.admin ? <div data-testid="agents-system-link"><Panel link icon={ShieldCheck} title="Inbyggda agenter" description="Förslagen, Skriv och Granska med AI, tipsen och sammanställningarna är inställningar för företaget.">
      <Button asChild variant="outline"><Link href={SYSTEM_AGENTS_HREF} className="stretched-link"><Settings2 />Öppna under Arbetssätt</Link></Button>
    </Panel></div> : null}
  </div></ListSplit>;
}

/** A row of Rader: beside the preview the shown agent's row is marked and keeps its place. */
function AgentRow({ href, status, children }: { href: string; status: string; children: ReactNode }) {
  const split = useListSplit();
  return <div role="row" data-status={status} data-work-key={href} data-open-beside={split.openHref === href || undefined} className={cn(LIST_TABLE_ROW, "relative grid-cols-[minmax(0,1fr)_auto]", AGENT_GRID)} data-testid="agents-row">{children}</div>;
}

const PANE_RUNS = 5;
/**
 * Förhandsvisningen bredvid Agenter (2026-12-15): what the row does not say – what the agent is told to do, what it may do without
 * asking, who gets the result, changes that wait for the owner, and its latest runs (the same answer as the agent's own page).
 */
function AgentPreview({ open, mission }: { open: ListSplitPane; mission: Mission | null }) {
  const id = new URL(open.href, "http://local").searchParams.get("mission") ?? "";
  const { data, error } = usePreview<{ mission: Mission; runs: Run[] }>(`/api/agents?mission=${encodeURIComponent(id)}`);
  const item = data?.mission ?? mission;
  const runs = data?.runs ?? [];
  const recipients = item ? recipientsText(item) : "";
  return <ListPreviewPane kind="Agent" title={item?.name || "Agent"} {...open} error={error} loading={data ? undefined : "Hämtar agenten…"} testId="agents-pane"
    badges={item ? <StatusPill tone={item.status === "active" ? "success" : "neutral"}>{item.status === "active" ? AGENT_STATUS_LABEL.active : AGENT_STATUS_LABEL.paused}</StatusPill> : undefined}
    facts={item ? [
      item.lastRunAt ? { label: "Senast körd", value: `${formatSwedish(item.lastRunAt, WHEN)}${item.lastOutcomeLabel ? ` · ${item.lastOutcomeLabel}` : ""}` } : null,
      { label: "Utan att fråga", value: withoutAskingText(item.target) },
      recipients ? { label: "Mottagare", value: recipients } : null,
    ] : undefined}>
    {item?.pausedReason ? <p className="notice text-sm" data-testid="agents-pane-paused">{item.pausedReason}</p> : null}
    {item?.mine && item.waiting ? <p className="notice text-sm" data-testid="agents-pane-waiting">{item.waiting === 1 ? "1 ändring väntar" : `${item.waiting} ändringar väntar`} på att du godkänner eller avvisar den. Öppna agenten för att svara.</p> : null}
    <PreviewText>{item?.instruction}</PreviewText>
    <PreviewRows title="Senaste körningar" total={runs.length} testId="agents-pane-runs"
      rows={runs.slice(0, PANE_RUNS).map((run) => ({ id: run.id, name: formatSwedish(run.createdAt, WHEN), note: run.message ?? undefined, value: <StatusPill tone={run.tone}>{run.statusLabel}</StatusPill> }))} />
  </ListPreviewPane>;
}

// ---------- a built-in agent at its older address ----------

function SystemAgentPage({ agentId, overview, onChanged }: { agentId: string; overview: Overview; onChanged: () => Promise<void> }) {
  const agent = overview.system.find((item) => item.id === agentId);
  usePageTrail({ heading: agent?.name ?? "Inbyggd agent" }, { mission: `system:${agentId}` });
  return <div className="space-y-4" data-testid="agents-editor">
    <PageHeader title={agent?.name ?? "Agenten finns inte"} description={agent ? `${agent.does} Alla inbyggda agenter finns under Inställningar › Arbetssätt › ${AI_NAME}.` : undefined}
      actions={<PageBackButton href={VIEW} label="Agenter" testId="agents-back" />} />
    {agent ? <Panel icon={ShieldCheck} title="Inställningar"><SystemAgentEditor agent={agent} admin={overview.options.admin} demo={Boolean(overview.demo)} onChanged={onChanged} /></Panel> : null}
  </div>;
}

// ---------- one agent: its card and its run history ----------

const blankDraft = (): MissionDraft => ({ name: "", instruction: "", templateKey: "custom", scope: { projectIds: [], roundScheduleId: null, sources: ["work_orders"], period: "week" }, schedule: { kind: "weekly", weekdays: [1], time: "07:00" }, target: { kind: "report", publish: "draft", channels: [] }, feedback: ["NOTICE"] });
const FEEDBACK_WORD: Record<(typeof FEEDBACK_CHANNELS)[number], string> = { EMAIL: "e-post", NOTICE: "en notis", CHAT: "en sammanfattning i chatten" };
const words = (items: readonly string[]) => items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} och ${items[items.length - 1]}`;
const RUNS_SHOWN = 5;
type CardKey = "what" | "when" | "basis" | "result" | "who";

function draftFromTemplate(template: AgentTemplate | undefined): MissionDraft {
  if (!template) return blankDraft();
  return { name: template.key === "custom" ? "" : template.name, instruction: "", templateKey: template.key, scope: { projectIds: [], roundScheduleId: null, ...template.defaults.scope, ...(template.key === "custom" ? { sources: [...template.sources], period: "week" as const } : {}) },
    schedule: template.defaults.schedule, target: { ...template.defaults.target, channels: [...template.defaults.target.channels] }, feedback: [...template.defaults.feedback] };
}

/** When and to whom, in plain words: "Den körs måndagar 07:00. Du får resultatet som e-post." */
function whenAndWho(draft: MissionDraft) {
  const others = (draft.recipients?.userIds.length ?? 0) + (draft.recipients?.roles.length ?? 0);
  return `Den körs ${missionScheduleText(draft.schedule).toLocaleLowerCase("sv")}. ${draft.feedback.length ? `Du får resultatet som ${words(draft.feedback.map((channel) => FEEDBACK_WORD[channel]))}` : "Inget sätt att få resultatet är valt"}${others ? ", och de mottagare du valt får det som e-post" : ""}.`;
}
/** A template-based agent's own words: what the template does, when and to whom. Unchanged, the template's rules run it. */
const templateText = (template: AgentTemplate, draft: MissionDraft) => `${template.does} ${whenAndWho(draft)}`;

/**
 * Agentens sida (ärende 62 etapp 3): the agent card – Namn, Gör, När, Läser, Resultat, Till vem, Får göra utan att fråga and the cost
 * – each part with Ändra and Klar, and the run history beside it (under it on a phone), where a change the agent proposed waits open
 * with Godkänn and Avvisa. Top right: Mer (Testa, Kör en gång, Stäng av, Ta över, Ta bort), Agenter and Spara or Slå på. Ny agent is
 * the same page with a choice of example at the top; the words Workflow AI's chat hands over (`&words=`) are read once into the card.
 * Saving follows the Workflow rule: a new agent is saved off at its first change, an agent that is off saves itself, one that is on
 * needs Spara.
 */
function AgentDetail({ id, templateKey, openRun, overview, onChanged }: { id: string; templateKey: string | null; openRun: string | null; overview: Overview; onChanged: () => Promise<void> }) {
  const router = useRouter();
  // The draft a new page saved at its first change: kept as state for the page, and in a ref for the load that follows the address.
  const created = useRef<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const missionId = id === "new" ? createdId : id;
  const isNew = !missionId;
  const [mission, setMission] = useState<Mission | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [shownRuns, setShownRuns] = useState(RUNS_SHOWN);
  const startTemplate = overview.templates.find((item) => item.key === (templateKey ?? "custom"));
  // An existing agent has no draft until it is read: never a blank one in its place.
  const [draft, setDraft] = useState<MissionDraft | null>(() => id === "new" ? draftFromTemplate(startTemplate) : null);
  const [saved, setSaved] = useState(() => id === "new" ? JSON.stringify(draft) : "");
  const names = useMemo(() => Object.fromEntries((overview.options.members ?? []).map((member) => [member.id, member.name])), [overview.options.members]);
  const [openCard, setOpenCard] = useState<CardKey | null>(null);
  // Mallen var startpunkten: the template the agent followed, while the owner may still go back to it.
  const [fromTemplate, setFromTemplate] = useState<string | null>(null);
  const [check, setCheck] = useState<MissionCheck | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirm, confirmElement] = useConfirm();
  const template = overview.templates.find((item) => item.key === draft?.templateKey);
  const custom = overview.templates.find((item) => item.key === "custom");
  usePageTrail({ heading: draft?.name.trim() || (isNew ? "Ny agent" : mission?.name || "Agent") }, { mission: id });

  const loadMission = useCallback(async () => {
    if (id === "new" || id === created.current) return;
    try {
      const data = await api<{ mission: Mission; runs: Run[] }>(`/api/agents?mission=${encodeURIComponent(id)}`, { cache: "no-store" });
      const loaded = draftOf(data.mission);
      setMission(data.mission); setRuns(data.runs); setDraft(loaded); setSaved(JSON.stringify(loaded));
    } catch (cause) { setMessage({ text: (cause as Error).message, error: true }); }
  }, [id]);
  useLoadEffect(loadMission);
  // Kör en gång runs in the background (2026-11-21): while a run is Väntar or Pågår the page asks again, and shows it as done.
  const running = runs.some((item) => item.status === "queued" || item.status === "running");
  useEffect(() => {
    if (!running || !missionId) return;
    const timer = window.setInterval(() => {
      void api<{ mission: Mission; runs: Run[] }>(`/api/agents?mission=${encodeURIComponent(missionId)}`, { cache: "no-store" }).then((data) => { setRuns(data.runs); setMission(data.mission); }).catch(() => undefined);
    }, 2_500);
    return () => window.clearInterval(timer);
  }, [running, missionId]);

  // The check on every change of the draft, a moment after it stops. Free, no AI.
  const draftKey = draft ? JSON.stringify(draft) : "";
  useEffect(() => {
    if (!draftKey) return;
    const timer = window.setTimeout(() => {
      void api<{ check: MissionCheck }>("/api/agents", { method: "POST", body: JSON.stringify({ action: "check", mission: JSON.parse(draftKey), ...(missionId ? { missionId } : {}) }) })
        .then((answer) => setCheck(answer.check)).catch(() => undefined);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [draftKey, missionId]);

  const post = async <T,>(body: Record<string, unknown>) => api<T>("/api/agents", { method: "POST", body: JSON.stringify(body) });
  const mine = isNew || Boolean(mission?.mine);
  const editable = mine && !overview.demo;
  const active = mission?.status === "active";
  const dirty = Boolean(draft) && draftKey !== saved;
  const named = (value: MissionDraft) => ({ ...value, name: value.name.trim() || "Ny agent" });

  /** Saves the draft as it is (a new one off, one that is off as it is); never switches it on. True when saved. */
  const saveDraft = async () => {
    if (!draft || !editable) return false;
    const sent = draftKey;
    try {
      if (!missionId) {
        const answer = await post<{ mission: Mission }>({ action: "create", mission: named(draft), active: false });
        created.current = answer.mission.id; setCreatedId(answer.mission.id);
        adoptCreated(answer.mission.id, `new:${templateKey ?? ""}`);
        setMission(answer.mission); setSaved(sent);
        router.replace(missionHref(answer.mission.id));
        void onChanged();
        return true;
      }
      const answer = await post<{ mission: Mission; runs: Run[] }>({ action: "update", missionId, mission: named(draft), version: mission?.version });
      setMission(answer.mission); setRuns(answer.runs); setSaved(sent);
      return true;
    } catch (cause) { setMessage({ text: (cause as Error).message, error: true }); return false; }
  };
  // Lika är rätt: a new agent is saved off at its first change; one that is off saves itself after a calm pause.
  useFirstChangeSave({ isNew, dirty, ready: editable, busy: Boolean(busy), change: draftKey, save: saveDraft });
  const saveRef = useRef(saveDraft);
  useEffect(() => { saveRef.current = saveDraft; });
  // Spara-regeln (2026-12-02): an agent that is off saves itself with the same status as every autosaving document.
  const [autoState, setAutoState] = useState<AutosaveState>("idle");
  useEffect(() => {
    if (isNew || active || !dirty || !editable || busy) return;
    const timer = window.setTimeout(() => { setAutoState("saving"); void saveRef.current().then((ok) => setAutoState(ok ? "idle" : "error"), () => setAutoState("error")); }, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [isNew, active, dirty, editable, busy, draftKey]);
  const autoStatus = missionId && editable && !active ? saveIndicator({ state: autoState, dirty, autosave: true, savedAt: "" }) : null;
  // An agent that is on waits for Spara: every way out asks. One that is off saves on the way out instead.
  useUnsavedGuard(dirty && editable, confirm, active ? undefined : saveDraft);

  // The words Workflow AI's chat hands over (&words=, the chat's Agent mode): read once into the card with Workflow's own rules.
  const sentWords = useRef(false);
  useEffect(() => {
    if (id !== "new" || sentWords.current) return;
    const text = new URLSearchParams(window.location.search).get("words")?.trim();
    if (!text || text.length < 2) return;
    sentWords.current = true;
    // The words of the address are read once, when the page opens.
    void api<{ draft: MissionDraft; check: MissionCheck }>("/api/agents", { method: "POST", body: JSON.stringify({ action: "interpret", text }) })
      .then((answer) => { setDraft(answer.draft); setCheck(answer.check); setMessage({ text: "Agenten är ifylld utifrån dina ord. Kontrollera korten och tryck Slå på." }); })
      .catch((cause) => setMessage({ text: `Det gick inte att läsa orden. ${(cause as Error).message}`, error: true }));
  }, [id]);

  /** Spara (on) or Slå på (new or off): the whole check must be green. */
  const save = async () => {
    if (!draft) return;
    setBusy("save"); setMessage(null);
    try {
      let after: { mission: Mission; runs?: Run[] };
      if (!missionId) {
        after = await post<{ mission: Mission }>({ action: "create", mission: named(draft), active: true });
        created.current = after.mission.id; setCreatedId(after.mission.id);
        adoptCreated(after.mission.id, `new:${templateKey ?? ""}`);
        setSaved(draftKey);
        router.replace(missionHref(after.mission.id));
      } else {
        const answer = await post<{ mission: Mission; runs: Run[] }>({ action: "update", missionId, mission: named(draft), version: mission?.version });
        setSaved(draftKey);
        after = active ? answer : await post<{ mission: Mission; runs: Run[] }>({ action: "resume", missionId });
      }
      // The list is read again first, so Agenter never shows the state from before when the person goes back at once.
      await onChanged();
      setMission(after.mission); if (after.runs) setRuns(after.runs); setFromTemplate(null); setOpenCard(null);
      setMessage({ text: `Sparat. Agenten är på${after.mission.nextRunAt ? ` och körs nästa gång ${formatSwedish(after.mission.nextRunAt, WHEN)}` : ""}.${after.mission.firstRunPending ? " Första körningen sparar alltid ett utkast i stället för att publicera." : ""}` });
    } catch (cause) { setMessage({ text: `Det gick inte att spara. ${(cause as Error).message}`, error: true }); } finally { setBusy(null); }
  };
  const act = async (action: string, extra: Record<string, unknown> = {}, done?: string) => {
    if (!missionId) return;
    setBusy(action); setMessage(null);
    try { const answer = await post<{ mission: Mission; runs: Run[] }>({ action, missionId, ...extra }); await onChanged(); setMission(answer.mission); setRuns(answer.runs); if (done) setMessage({ text: done }); }
    catch (cause) { setMessage({ text: (cause as Error).message, error: true }); } finally { setBusy(null); }
  };
  const remove = async () => {
    if (!missionId || !(await confirm({ title: "Ta bort agenten?", message: "Agenten tas bort. Det agenten redan har skapat finns kvar, och körhistoriken sparas.", confirmLabel: "Ta bort", tone: "danger" }))) return;
    setBusy("delete");
    try { setSaved(draftKey); await post({ action: "delete", missionId }); await onChanged(); router.push(VIEW); } catch (cause) { setMessage({ text: (cause as Error).message, error: true }); setBusy(null); }
  };
  /** Testa: everything but saving, publishing and sending; the result shows under the card. */
  const tryRun = async () => {
    if (!draft) return;
    setBusy("preview"); setMessage(null); setPreview(null);
    try { setPreview((await post<{ preview: Preview }>({ action: "preview", mission: draft, ...(missionId ? { missionId } : {}) })).preview); }
    catch (cause) { setMessage({ text: `Testet gick inte. ${(cause as Error).message}`, error: true }); } finally { setBusy(null); }
  };

  if (!draft) return message?.error ? <div className="space-y-4" data-testid="agents-editor"><PageHeader title="Agenten" actions={<PageBackButton href={VIEW} label="Agenter" testId="agents-back" />} /><p className="notice text-destructive" role="alert">{message.text}</p></div>
    : <div data-testid="agents-editor"><PageSkeleton label="Hämtar agenten…" panels={2} rows={3} /></div>;
  const problems = check?.problems ?? [];
  const problemOf = (...fields: MissionProblem["field"][]) => problems.filter((item) => fields.includes(item.field)).map((item) => item.message).join(" ") || undefined;
  const set = (patch: Partial<MissionDraft>) => setDraft({ ...draft, ...patch });
  const ok = Boolean(check?.ok);
  const notOkReason = !check ? "Kontrollerar…" : ok ? null : "Rätta det som är markerat först.";
  const isCustom = draft.templateKey === "custom";
  const target = draft.target;
  const text = isCustom || !template ? draft.instruction : templateText(template, draft);
  /** Gör, the text itself: unchanged, a template agent follows its template; any edit makes it Med egna ord (Workflow AI). */
  const changeText = (value: string) => {
    if (!isCustom && template) {
      if (value.trim() === text.trim()) return;
      setFromTemplate(template.key);
      setDraft({ ...ownWordsFrom({ ...draft, instruction: value }), instruction: value });
    } else setDraft({ ...draft, instruction: value });
  };
  /** What it reads or makes, outside the template's own part, makes it Med egna ord too. */
  const changeWhat = (patch: Partial<MissionDraft>, leavesTemplate: boolean) => {
    const next = { ...draft, ...patch };
    if (leavesTemplate && !isCustom && template) { setFromTemplate(template.key); setDraft({ ...ownWordsFrom(next), instruction: templateText(template, next) }); }
    else setDraft(next);
  };
  const backToTemplate = () => {
    const original = overview.templates.find((item) => item.key === fromTemplate);
    if (!original) return;
    const fresh = draftFromTemplate(original);
    setDraft({ ...draft, templateKey: original.key, instruction: "", scope: { ...fresh.scope, projectIds: draft.scope.projectIds, roundScheduleId: draft.scope.roundScheduleId }, target: fresh.target });
    setFromTemplate(null);
    setMessage({ text: `Agenten följer exemplet ${original.name} igen, med Workflows egna regler.` });
  };
  const sources: readonly SourceKey[] = isCustom ? (draft.scope.sources?.length ? draft.scope.sources : ["work_orders"]) : (template?.sources ?? []);
  // What it makes: the template's own, and everything Med egna ord can make (choosing one of those makes it Med egna ord).
  const targetKinds = TARGET_KINDS.filter((kind) => (template?.targets.includes(kind) || custom?.targets.includes(kind)) && (kind !== "news" || overview.options.news));
  // The on/off words (2026-11-23): the header says På or Av, the switch-off is Stäng av, and the primary button of an agent that
  // is off is Slå på (it saves first).
  const saveLabel = active ? "Spara" : "Slå på";
  const stateText = !missionId || !mission ? "Agenten är av. Den är inte sparad ännu." : active ? `Agenten är på.${mission.nextRunAt ? ` Nästa körning ${formatSwedish(mission.nextRunAt, WHEN)}.` : ""}` : `Agenten är av.${mission.pausedReason ? ` ${mission.pausedReason}` : ""}`;
  const saveReason = !editable ? "Det går inte att spara i demot." : busy ? null : notOkReason ?? (active && !dirty ? "Inga ändringar att spara." : null);
  const waiting = mission?.mine ? runs.reduce((sum, item) => sum + (item.actions ?? []).filter((action) => action.state === "proposed").length, 0) : 0;

  const cardProblem: Record<CardKey, string | undefined> = {
    what: problemOf("instruction", "general", "owner"), when: problemOf("schedule"), basis: problemOf("scope"), result: problemOf("target", "channels"), who: problemOf("feedback", "recipients"),
  };
  const others = recipientsText(draft, names);
  const cardValue: Record<CardKey, string> = {
    what: isCustom ? (draft.instruction.trim() || "Inte skrivet ännu. Tryck Ändra och skriv vad agenten ska göra.") : template?.does ?? "",
    when: missionScheduleText(draft.schedule),
    basis: `${words(sources.map((source) => SOURCE_LABEL[source])) || "Exemplets eget underlag"}${isCustom ? `, ${PERIOD_LABEL[draft.scope.period ?? "week"].toLocaleLowerCase("sv")}` : ""}${draft.scope.projectIds.length ? `, bara ${draft.scope.projectIds.length === 1 ? "ett projekt" : `${draft.scope.projectIds.length} projekt`}` : ""}`,
    result: `${TARGET_LABEL[target.kind]}${target.kind === "post" || target.kind === "news" ? `, ${PUBLISH_LABEL[target.publish].toLocaleLowerCase("sv")}` : ""}${target.kind === "actions" && target.tools?.length ? `: ${words(target.tools.map((name) => toolTitle(name).toLocaleLowerCase("sv")))}` : ""}${target.attachPdf ? ", med PDF i e-posten" : ""}`,
    who: draft.feedback.length ? `${words(draft.feedback.map((channel) => FEEDBACK_LABEL[channel]))} till dig${others ? `, och e-post till ${others}` : ""}` : "Inte valt ännu",
  };
  const cardMissing: Record<CardKey, boolean> = { what: isCustom && draft.instruction.trim().length < 10, when: false, basis: false, result: false, who: !draft.feedback.length };
  const whatFields = <div className="space-y-3">
    <Field id="agents-instruction" label="Vad ska agenten göra?" multiline value={text} onChange={changeText}
      help={isCustom ? `Agenten följer dina egna ord och använder ${AI_NAME}, med dina behörigheter.` : "Så länge texten är oförändrad följer agenten exemplet med Workflows egna regler. Det kostar inget och använder ingen AI."} />
    {fromTemplate ? <Button type="button" size="sm" variant="outline" onClick={backToTemplate} data-testid="agents-back-to-template"><RotateCcw />Följ exemplet igen</Button> : null}
  </div>;
  const whenFields = <AgentScheduleFields schedule={draft.schedule} onChange={(schedule) => set({ schedule })} error={problemOf("schedule")} />;
  const whoFields = <div className="space-y-3">
    <div className="flex flex-wrap gap-x-4 gap-y-1" data-testid="agents-feedback">
      {FEEDBACK_CHANNELS.map((channel) => <CheckboxRow key={channel} className="min-h-9" rowProps={{ title: FEEDBACK_HELP[channel] }} checked={draft.feedback.includes(channel)} onCheckedChange={(on) => set({ feedback: on === true ? [...draft.feedback, channel] : draft.feedback.filter((item) => item !== channel) })} data-testid={`agents-feedback-${channel}`} label={FEEDBACK_LABEL[channel]} />)}
    </div>
    <Recipients draft={draft} members={overview.options.members ?? []} choice={check?.recipients} onChange={(recipients) => set({ recipients })} />
  </div>;
  const resultFields = <div className="space-y-3">
    <Field id="agents-target" label="Resultat" value={target.kind} options={targetKinds} optionLabels={TARGET_LABEL}
      onChange={(kind) => { const next = kind as MissionDraft["target"]["kind"]; changeWhat({ target: { ...target, kind: next, ...(next === "actions" ? { tools: target.tools ?? [] } : {}) } }, Boolean(template && !template.targets.includes(next))); }} />
    {target.kind === "post" || target.kind === "news" ? <div role="radiogroup" aria-label="Publicering" className="grid gap-1.5" data-testid="agents-publish">
      {(["draft", "auto"] as const).map((mode) => <label key={mode} className={cn("flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm", target.publish === mode ? "border-primary/50 bg-secondary" : "hover:bg-muted")}>
        <input type="radio" name="agents-publish" checked={target.publish === mode} onChange={() => set({ target: { ...target, publish: mode } })} className="mt-1 accent-[var(--primary)]" data-testid={`agents-publish-${mode}`} />
        <span><span className="block font-medium">{PUBLISH_LABEL[mode]}</span><span className="block text-xs text-muted-foreground">{mode === "draft" ? "Du publicerar själv." : "Agenten publicerar, men sparar ett utkast när det är känsligt."}</span></span>
      </label>)}
    </div> : null}
    {target.kind === "post" ? <fieldset className="space-y-1" data-testid="agents-channels"><legend className="text-xs font-medium">Var inlägget publiceras</legend>
      {POST_CHANNELS.map((channel) => { const connection = overview.options.connections[channel]; return <CheckboxRow key={channel} className={cn("min-h-9", !connection?.connected && "text-muted-foreground")} checked={target.channels.includes(channel)} onCheckedChange={(on) => set({ target: { ...target, channels: on === true ? [...target.channels, channel] : target.channels.filter((item) => item !== channel) } })} data-testid={`agents-channel-${channel}`} label={<>{POST_CHANNEL_LABEL[channel]}{connection?.name ? ` (${connection.name})` : ""}{!connection?.connected ? " – inte kopplat" : target.publish === "auto" && !connection.publishing ? " – publicering avstängd" : ""}</>} />; })}
    </fieldset> : null}
    {target.kind === "actions" ? <fieldset className="space-y-1" data-testid="agents-action-tools"><legend className="text-xs font-medium">Vad agenten får ändra (med dina behörigheter)</legend>
      <div className="flex flex-wrap gap-x-4">{ACTION_TOOLS.map((tool) => <CheckboxRow key={tool.name} className="min-h-9" checked={(target.tools ?? []).includes(tool.name)} onCheckedChange={(on) => set({ target: { ...target, tools: on === true ? [...(target.tools ?? []), tool.name] : (target.tools ?? []).filter((item) => item !== tool.name) } })} data-testid={`agents-tool-${tool.name}`} label={tool.title} />)}</div>
      <p className="text-xs text-muted-foreground">Agenten frågar först. Varje ändring väntar under Körhistorik tills du väljer Godkänn.</p>
    </fieldset> : null}
    <Field id="agents-report" label="Rapportmall (PDF)" value={target.report ?? ""} options={["", ...REPORT_TEMPLATES.map((item) => item.key)]} optionLabels={{ "": "Exemplets egen", ...Object.fromEntries(REPORT_TEMPLATES.map((item) => [item.key, item.name])) }}
      onChange={(report) => set({ target: { ...target, report: report || null } })} />
    <CheckboxRow className="min-h-9" checked={Boolean(target.attachPdf)} onCheckedChange={(on) => set({ target: { ...target, attachPdf: on === true } })} data-testid="agents-attach-pdf" label="Bifoga rapporten som PDF i e-posten" />
    {check?.cautions.length ? <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground" data-testid="agents-cautions">{check.cautions.map((item) => <li key={item}>{item}</li>)}</ul> : null}
  </div>;
  const basisFields = <div className="space-y-3">
    <fieldset className="space-y-1" data-testid="agents-sources"><legend className="text-xs font-medium">Vad agenten läser</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">{SOURCE_KEYS.map((key) => <CheckboxRow key={key} className="min-h-9" checked={sources.includes(key)} onCheckedChange={(on) => { const next = on === true ? [...new Set([...sources, key])] : sources.filter((item) => item !== key); changeWhat({ scope: { ...draft.scope, sources: next.length ? next : ["work_orders"] } }, true); }} data-testid={`agents-source-${key}`} label={SOURCE_LABEL[key]} />)}</div>
    </fieldset>
    <Field id="agents-period" label="Period" value={draft.scope.period ?? "week"} options={Object.keys(PERIOD_LABEL)} optionLabels={PERIOD_LABEL}
      onChange={(period) => changeWhat({ scope: { ...draft.scope, period: period as NonNullable<MissionDraft["scope"]["period"]>, sources: [...sources] } }, true)} />
    {template?.needs.round ? <Field id="agents-round" label="Driftrond" value={draft.scope.roundScheduleId ?? ""} options={["", ...overview.options.rounds.map((item) => item.id)]} optionLabels={{ "": "Välj rond", ...Object.fromEntries(overview.options.rounds.map((item) => [item.id, item.name])) }}
      onChange={(roundScheduleId) => set({ scope: { ...draft.scope, roundScheduleId: roundScheduleId || null } })} /> : null}
    {overview.options.projects.length ? <fieldset className="space-y-1.5"><legend className="text-xs font-medium">Bara de här projekten (inget valt: allt du får se)</legend>
      <div className="flex max-h-40 flex-wrap gap-x-4 gap-y-1 overflow-y-auto">{overview.options.projects.map((project) => <CheckboxRow key={project.id} className="min-h-9" checked={draft.scope.projectIds.includes(project.id)} onCheckedChange={(on) => set({ scope: { ...draft.scope, projectIds: on === true ? [...draft.scope.projectIds, project.id] : draft.scope.projectIds.filter((item) => item !== project.id) } })} label={project.name} />)}</div>
    </fieldset> : null}
    {!isCustom ? <p className="text-xs text-muted-foreground">Ändrar du vad agenten läser följer den dina egna ord i stället för exemplet, och använder {AI_NAME}.</p> : null}
  </div>;
  const CARDS: { key: CardKey; title: string; icon: typeof Bot; fields: React.ReactNode }[] = [
    { key: "what", title: "Gör", icon: Bot, fields: whatFields }, { key: "when", title: "När", icon: CalendarClock, fields: whenFields }, { key: "basis", title: "Läser", icon: ListChecks, fields: basisFields },
    { key: "result", title: "Resultat", icon: ClipboardCheck, fields: resultFields }, { key: "who", title: "Till vem", icon: Send, fields: whoFields },
  ];
  const demoReason = overview.demo ? "Agenter går inte att köra i demot." : null;
  const moreItems: EditorMenuItem[] = [
    { label: busy === "preview" ? "Testar…" : "Testa", icon: Eye, disabled: Boolean(busy) || !check, onSelect: () => void tryRun(), testId: "agents-preview" },
    ...(missionId && mission?.mine ? [{ label: running ? "Körs…" : "Kör en gång", icon: Play, disabled: Boolean(busy) || !ok || dirty || Boolean(overview.demo), onSelect: () => void act("run_now", { nonce: crypto.randomUUID() }, "Körningen har startat. Körhistoriken visar när den är klar."), testId: "agents-run-now" }] : []),
    ...(missionId && mission && active ? [{ label: "Stäng av", icon: Pause, disabled: Boolean(busy) || Boolean(overview.demo), onSelect: () => void act("pause", {}, "Agenten är av. Ändringar sparas nu av sig själva."), testId: "agents-pause" }] : []),
    ...(missionId && mission && !mission.mine && overview.options.admin ? [{ label: "Ta över agenten", icon: UserCheck, disabled: Boolean(busy) || Boolean(overview.demo), onSelect: () => void act("take_over", {}, "Du äger nu agenten. Kontrollera den och slå på den igen."), testId: "agents-take-over" }] : []),
    ...(missionId && mission ? [{ label: "Ta bort", icon: Trash2, danger: true, disabled: Boolean(busy) || Boolean(overview.demo), onSelect: () => void remove(), testId: "agents-delete" }] : []),
  ];

  return <div className="space-y-4" data-testid="agents-editor" data-state={active ? "on" : "off"}>
    {confirmElement}
    {/* Knappar uppe till höger (2026-11-15; utredningen 2.5): Mer with the seldom used, Agenter, and Spara or Slå på furthest right. */}
    <PageHeader title={draft.name.trim() || (isNew ? "Ny agent" : mission?.name || "Agent")}
      description={`${stateText}${mission && !mission.mine ? ` Ägare: ${mission.ownerName}.` : ""}`}
      actions={<>
        <EditorMoreMenu label="Mer" testId="agents-more-menu" triggerClassName="size-[var(--control-h)] max-lg:size-11" items={moreItems} />
        <PageBackButton href={VIEW} label="Agenter" testId="agents-back" />
        {mine ? <Button type="button" disabled={Boolean(saveReason) || Boolean(busy)} disabledReason={saveReason ?? demoReason} busy={busy === "save"} busyLabel="Sparar…" onClick={() => void save()} data-testid="agents-save">{saveLabel}</Button> : null}
      </>} />
    {overview.demo ? <p className="notice" role="status">I demot går det att titta på agenten och ändra korten, men inget sparas eller körs.</p> : null}
    {message ? <p className={cn("notice", message.error && "text-destructive")} role="status" data-testid="agents-message">{message.text}</p> : null}
    {autoStatus ? <p className={cn("min-w-28 text-xs", autoStatus.tone === "error" ? "text-destructive" : "text-muted-foreground")} role="status" data-testid="agents-save-state">{autoStatus.label}</p> : null}
    {editable && active && dirty ? <p className="notice" role="status" data-testid="agents-unsaved">Osparade ändringar. Agenten är på, så ändringarna gäller först när du trycker Spara.</p> : null}
    {waiting ? <p className="notice" role="status" data-testid="agents-waiting">{waiting === 1 ? "En ändring" : `${waiting} ändringar`} som agenten föreslog väntar på dig. Välj Godkänn eller Avvisa under Körhistorik.</p> : null}

    {/* The card to the left and the run history to the right from lg; on a phone and a tablet the card first and the history under it. */}
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]" data-testid="agents-layout">
      <div className="min-w-0 space-y-3" data-testid="agents-cards">
        {/* Ny agent: start from an example or with own words (the examples are no rows in the list, ärende 62 etapp 3). */}
        {isNew && !overview.demo ? <Field id="agents-start" label="Börja från" value={draft.templateKey} options={overview.templates.map((item) => item.key)}
          optionLabels={Object.fromEntries(overview.templates.map((item) => [item.key, item.key === "custom" ? "Med egna ord" : `Exempel: ${item.name}`]))}
          onChange={(key) => router.replace(templateHref(key))} /> : null}
        <Field id="agents-name" label="Namn" value={draft.name} onChange={(name) => set({ name })} error={problemOf("name")} disabled={!mine} />
        {CARDS.map((card) => {
          const problem = cardProblem[card.key];
          const open = openCard === card.key;
          return <div key={card.key} data-testid={`agents-card-${card.key}`} data-problem={Boolean(problem) || undefined}>
            <Panel icon={card.icon} title={card.title}
              actions={<div className="flex items-center gap-2">
                {problem ? <StatusPill tone="danger">Rätta</StatusPill> : cardMissing[card.key] ? <StatusPill tone="warning">Saknas</StatusPill> : null}
                {mine ? <Button type="button" size="sm" variant={open ? "default" : "ghost"} onClick={() => setOpenCard(open ? null : card.key)} data-testid={`agents-card-${card.key}-${open ? "done" : "edit"}`}>{open ? "Klar" : "Ändra"}</Button> : null}
              </div>}>
              <div className="space-y-2">
                {open ? card.fields : <p className="text-sm" data-testid={`agents-card-${card.key}-value`}>{cardValue[card.key]}</p>}
                {problem && !(open && card.key === "when") ? <p className="text-xs text-destructive" role="alert" data-testid={`agents-card-${card.key}-problem`}>{problem}</p> : null}
                {card.key === "what" && template ? <p className="text-xs text-muted-foreground" data-testid="agents-never">{template.never}</p> : null}
                {card.key === "what" && check ? <p className="text-xs text-muted-foreground" data-testid="agents-cost">{check.cost.text}</p> : null}
                {card.key === "who" && check?.recipients?.excluded.length && !open ? <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-700 dark:text-amber-300">{check.recipients.excluded.map((item) => <li key={item.id}>{item.reason}</li>)}</ul> : null}
              </div>
            </Panel>
          </div>;
        })}
        {/* Får göra utan att fråga (utredningen 2.6): what Slå på allows on every run, in plain words; everything else waits for Godkänn. */}
        <div data-testid="agents-card-allowed"><Panel icon={Hand} title="Får göra utan att fråga">
          <p className="text-sm" data-testid="agents-card-allowed-value">{withoutAskingText(target)}</p>
        </Panel></div>
        {preview ? <div data-testid="agents-preview-panel"><Panel icon={Eye} title="Testkörning" actions={<Button type="button" size="sm" variant="ghost" onClick={() => setPreview(null)} data-testid="agents-preview-close">Stäng</Button>}>
          <p className="mb-2 text-sm">{preview.skip || preview.fail ? "Testet gick inte igenom:" : "Så här hade det blivit. Inget sparades, publicerades eller skickades."}</p>
          <PreviewView preview={preview} />
        </Panel></div> : null}
      </div>
      <div className="min-w-0" data-testid="agents-card-history">
        <Panel icon={History} title="Körhistorik" count={runs.length} collapsible foldKey="agent-runs" openWhen={Boolean(openRun) || lastWaitingIndex(runs) >= 0}>
          {!missionId ? <Empty compact title="Inga körningar än" description="Agenten har inte sparats än." />
            : runs.length ? <>
              <ol className="divide-y" data-testid="agents-runs">{runs.slice(0, Math.max(shownRuns, runs.findIndex((item) => item.id === openRun) + 1, lastWaitingIndex(runs) + 1)).map((item) => <RunRow key={item.id} run={item}
                open={item.id === openRun || item.actions?.some((action) => action.state === "proposed")} canResend={Boolean(mission?.mine) && !overview.demo} busy={Boolean(busy)}
                onResend={() => void act("resend", { runId: item.id }, "Beskedet är skickat igen. Inget skapades eller publicerades på nytt.")}
                onDecide={(index, approve) => void act("decide", { runId: item.id, index, approve }, approve ? "Ändringen är gjord." : "Ändringen är avvisad. Inget ändrades.")}
                onUndo={(index) => void act("undo", { runId: item.id, index }, "Ändringen är ångrad.")} />)}</ol>
              <ShowMore shown={Math.min(shownRuns, runs.length)} total={runs.length} onMore={() => setShownRuns((count) => count + RUNS_SHOWN)} testId="agents-runs-more" />
            </> : <Empty compact title="Inga körningar än" description="Agenten har inte körts än." />}
        </Panel>
      </div>
    </div>
  </div>;
}

/** The last run with a change that waits, so it is never hidden behind Visa fler. */
const lastWaitingIndex = (runs: readonly Run[]) => runs.reduce((last, item, index) => item.actions?.some((action) => action.state === "proposed") ? index : last, -1);

/** The parts of an agent the page edits (the view also has its state, owner and dates). */
function draftOf(mission: Mission): MissionDraft {
  const { name, instruction, templateKey, scope, schedule, target, feedback, recipients } = mission;
  return { name, instruction, templateKey, scope, schedule, target, feedback, ...(recipients ? { recipients } : {}) };
}

/** Fler mottagare: a role or chosen colleagues get the result by e-mail too; the check says who is left out and why. */
function Recipients({ draft, members, choice, onChange }: { draft: MissionDraft; members: { id: string; name: string }[]; choice?: MissionCheck["recipients"]; onChange: (recipients: MissionDraft["recipients"]) => void }) {
  const chosen = { userIds: draft.recipients?.userIds ?? [], roles: draft.recipients?.roles ?? [] };
  const setRoles = (role: RecipientRole, on: boolean) => onChange({ ...chosen, roles: on ? [...new Set([...chosen.roles, role])] : chosen.roles.filter((item) => item !== role) });
  const setUser = (userId: string, on: boolean) => onChange({ ...chosen, userIds: on ? [...new Set([...chosen.userIds, userId])] : chosen.userIds.filter((item) => item !== userId) });
  const excluded = new Map((choice?.excluded ?? []).map((item) => [item.id, item.reason]));
  return <fieldset className="space-y-1.5" data-testid="agents-recipients">
    <legend className="flex items-center gap-1.5 text-xs font-medium"><Users className="size-3.5" aria-hidden="true" />Fler mottagare (e-post)</legend>
    <p className="text-xs text-muted-foreground">Bara kollegor i företaget, och bara de som själva får läsa det agenten läser.</p>
    <div className="flex flex-wrap gap-x-4 gap-y-1">{RECIPIENT_ROLES.map((role) => <CheckboxRow key={role} className="min-h-9" checked={chosen.roles.includes(role)} onCheckedChange={(on) => setRoles(role, on === true)} data-testid={`agents-recipient-role-${role}`} label={RECIPIENT_ROLE_LABEL[role]} />)}</div>
    {members.length ? <div className="flex max-h-48 flex-wrap gap-x-4 gap-y-1 overflow-y-auto">{members.map((member) => <CheckboxRow key={member.id} className={cn("min-h-9", excluded.has(member.id) && "text-muted-foreground")} rowProps={{ title: excluded.get(member.id) }} checked={chosen.userIds.includes(member.id)} onCheckedChange={(on) => setUser(member.id, on === true)} data-testid={`agents-recipient-${member.id}`} label={member.name} />)}</div>
      : <p className="text-xs text-muted-foreground">Det finns inga andra aktiva medarbetare i företaget.</p>}
    {choice?.excluded.length ? <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-700 dark:text-amber-300" data-testid="agents-recipients-excluded">{choice.excluded.map((item) => <li key={item.id}>{item.reason}</li>)}</ul> : null}
  </fieldset>;
}

function PreviewView({ preview }: { preview: Preview }) {
  return <div className="space-y-3 text-sm" data-testid="agents-preview-result">
    {preview.skip || preview.fail ? <p className="text-destructive">{preview.skip ?? preview.fail}</p> : null}
    <p className="text-xs text-muted-foreground">Läste {Object.entries(preview.read).map(([what, count]) => `${count} ${what}`).join(", ") || "inget"}.</p>
    {preview.effects.map((effect, index) => <div key={index} className="rounded-lg border p-2" data-testid="agents-preview-effect">
      <p className="text-xs font-semibold">{effect.kind === "work_order" ? "Skulle skapa arbetsordern" : effect.decision === "publish" ? "Skulle publicera" : "Skulle spara ett utkast"}: {effect.title}</p>
      {effect.lines.map((line) => <p key={line} className="mt-0.5 whitespace-pre-wrap text-xs text-muted-foreground">{line}</p>)}
      {effect.reasons.length ? <ul className="mt-1 list-disc pl-4 text-xs">{effect.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
    </div>)}
    <div className="rounded-lg border bg-muted/40 p-2" data-testid="agents-preview-feedback">
      <p className="text-xs font-semibold">{preview.feedback.title}</p>
      <p className="mt-0.5 text-xs">{preview.feedback.summary}</p>
      <p className="mt-1 text-xs text-primary">{preview.feedback.links.join(" · ")}</p>
    </div>
    <ReportView report={preview.report} preview />
  </div>;
}

function ReportView({ report, preview = false }: { report: RunReport; preview?: boolean }) {
  if (!report?.sections?.length) return null;
  return <div className="space-y-2" data-testid="agents-report">{report.sections.map((section) => <div key={section.heading}>
    <p className="text-xs font-semibold">{section.heading}</p>
    <ul className="mt-0.5 space-y-0.5 text-xs">{section.rows.map((row, index) => <li key={index}>{row.href && !preview ? <Link href={row.href} className="text-primary hover:underline">{row.title}</Link> : row.title}{row.detail ? <span className="text-muted-foreground"> · {row.detail}</span> : null}</li>)}</ul>
  </div>)}</div>;
}

/** A change's state in the run's row: waiting, turned down, approved (with Ångra where it can be taken back) or taken back. */
const CHANGE_PILL: Record<string, { label: string; tone: "success" | "neutral" | "warning" }> = {
  proposed: { label: "Väntar på dig", tone: "warning" }, rejected: { label: "Avvisad", tone: "neutral" }, done: { label: "Godkänd", tone: "success" }, undone: { label: "Ångrad", tone: "neutral" },
};

function RunRow({ run, open, canResend, busy, onResend, onDecide, onUndo }: { run: Run; open: boolean; canResend: boolean; busy: boolean; onResend: () => void; onDecide: (index: number, approve: boolean) => void; onUndo: (index: number) => void }) {
  const status = RUN_STATUS_LABEL[run.status as keyof typeof RUN_STATUS_LABEL] ?? RUN_STATUS_LABEL.queued;
  const feedback = run.feedback ?? {};
  const failedFeedback = Object.values(feedback).includes("failed") || Object.values((feedback.recipients ?? {}) as Record<string, string>).includes("failed");
  const sentTo = Object.values((feedback.recipients ?? {}) as Record<string, string>).filter((value) => value === "sent").length;
  return <li className="py-1.5" data-testid={`agents-run-${run.id}`}>
    <FoldRow open={open} summary={<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="tabular-nums">{formatSwedish(run.createdAt, WHEN)}</span>
        <StatusPill tone={status.tone}>{run.statusLabel}</StatusPill>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{run.report?.summary || run.message || ""}</span>
        <span className="text-xs text-muted-foreground" data-testid="agents-run-payer">{run.payerText ?? (run.cost === "ai" ? `Krediter: ${run.chargedCredits}` : "Ingår")}{run.trigger === "manual" ? " · Kört en gång" : ""}</span>
      </div>}>
      <div className="space-y-2 text-sm">
        <p className="text-xs text-muted-foreground">Läste {Object.entries(run.read ?? {}).map(([what, count]) => `${count} ${what}`).join(", ") || "inget"}.</p>
        {sentTo ? <p className="text-xs text-muted-foreground">Skickades också till {sentTo === 1 ? "en kollega" : `${sentTo} kollegor`}.</p> : null}
        {["done", "nothing"].includes(run.status) ? <a href={`/api/agents?run=${encodeURIComponent(run.id)}&pdf=1`} target="_blank" rel="noopener" className="text-xs text-primary hover:underline" data-testid="agents-run-pdf">Visa rapporten (PDF)</a> : null}
        {run.actions?.length ? <ul className="space-y-1">{run.actions.map((item, index) => item.state === "proposed" || item.state === "rejected" || item.state === "undone" || (item.state === "done" && item.proposalId)
          // A change Workflow AI asked for waits for the owner (säkerhetsgranskningen 2026-11-24, G-07): what would change, then Godkänn or Avvisa.
          // Since the engine (steg 4) an approved change stays in the same row, with Ångra where it can be taken back – the chat's own rule.
          ? <li key={index} className="rounded-lg border p-2 text-xs" data-testid="agents-proposed-change" data-state={item.state}>
            <span className="flex flex-wrap items-center gap-2"><span className="font-medium">{item.label}</span><StatusPill tone={CHANGE_PILL[item.state]?.tone ?? "neutral"}>{CHANGE_PILL[item.state]?.label ?? ""}</StatusPill>
              {item.state === "done" && item.href ? <Link href={item.href} className="text-primary hover:underline">{item.linkText}</Link> : null}</span>
            {item.lines?.length ? <ul className="mt-1 space-y-0.5 text-muted-foreground">{item.lines.map((line) => <li key={line}>{line}</li>)}</ul> : null}
            {item.reason ? <span className="mt-1 block text-muted-foreground">{item.reason}</span> : null}
            {item.state === "proposed" && canResend ? <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={busy} onClick={() => onDecide(index, true)} data-testid="agents-change-approve">Godkänn</Button>
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onDecide(index, false)} data-testid="agents-change-reject">Avvisa</Button>
            </div> : null}
            {item.state === "done" && item.undoable && canResend ? <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onUndo(index)} data-testid="agents-change-undo"><RotateCcw />Ångra</Button>
            </div> : null}
          </li>
          : <li key={index} className="text-xs">{item.label}{item.href ? <> · <Link href={item.href} className="text-primary hover:underline">{item.linkText}</Link></> : null}{item.reason ? <span className="block text-muted-foreground">{item.reason}</span> : null}</li>)}</ul> : null}
        <ReportView report={run.report} />
        {run.message && run.status !== "done" ? <p className="text-xs text-muted-foreground">{run.message}</p> : null}
        {canResend && failedFeedback ? <Button type="button" size="sm" variant="outline" onClick={onResend} data-testid="agents-resend"><Send />Skicka beskedet igen</Button> : null}
      </div>
    </FoldRow>
  </li>;
}
