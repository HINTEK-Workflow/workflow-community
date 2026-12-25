"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Ban, Bell, CalendarClock, FileText, CheckCircle2, CircleDashed, CircleAlert, CircleSlash, ClipboardList, Clock, Pencil, Play, Printer, QrCode, Repeat, Trash2, MapPin, Plus, UserRound } from "lucide-react";
import { notDoneLine } from "@/lib/workflow/round-outcome";
import { RoundNotDoneDialog } from "./round-not-done-dialog";
import { Badge } from "@/components/ui/badge";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { Empty, DialogActions, FormPage, FormPanel, NoPermission, ShowMore } from "@/features/kfid/ui";
import { DialogPage } from "@/features/kfid/dialog-page";
import { cn } from "@/lib/utils";
import { formatSwedish, swedishDayKey } from "@/lib/swedish-time";
import { BUILTIN_ROUND_USAGE, applySchedulePreset, defaultScheduleReminders, formScheduleInputSchema, occurrenceHandled, occurrenceOverdue, ruleAnyDay, roundWhereLabel, usageStatus, usageValidityText, type FormScheduleInput, type ScheduleOccurrenceState, type ScheduleView } from "@/lib/workflow/form-schedule";
import { indicatorBadge, indicatorText } from "./indicator-tone";
import { PlaceMap, useMapStatus } from "./map-view";
import { occurrenceChipDate, roundFormNotice, roundHref } from "@/lib/workflow/form-schedule";
import { ROUND_VALIDITY, roundPeriodError, roundStartAction, roundValidityPeriod, usageNewCheckHref, type RoundHolderInput, type RoundValidity } from "@/lib/workflow/round-work-orders";
import type { WhereValue } from "@/lib/workflow/work-order-where";
import type { CustomerItem } from "@/features/kfid/types";
import { useCustomerOptions } from "@/features/kfid/customer-options";
import { Segmented } from "@/components/list-filter-bar";
import { WhereField } from "./where-field";
import { RoundRuleFields } from "./round-rule-fields";
import { RowChevron } from "@/components/row-chevron";
import { AreaIcon } from "@/components/area-icon";
import { PageHeader } from "@/components/page-shell";
import { LIST_ACTIONS_COLUMN, ListCardFacts, ListFilterBar, ListTable, useListPrefs } from "@/components/list-filter-bar";
import { useListPreviewOn } from "@/components/list-preview";
import { ListPreviewPane, PreviewRows } from "@/components/list-preview-pane";
import { ListSplit, type ListSplitPane } from "@/components/list-split";
import { useListSplit } from "@/components/list-split-context";
import { usePreview } from "@/features/previews/register-previews";
import { useEntryState } from "@/components/history-nav";
import { listSortOptions } from "@/lib/list-filter";
import { ROUND_FILTER_LABEL, ROUND_FILTERS, ROUND_PAGE, ROUND_SORTS, roundListHref, roundListPage, type RoundFilter, type RoundListQuery, type RoundPin, type RoundStats } from "@/lib/workflow/round-list";
import type { PagedList } from "@/lib/paged-list";
import { usePagedList } from "@/features/kfid/use-paged-list";
import type { WorkListScope } from "@/lib/workflow/work-list";
import { useRouter, useSearchParams } from "next/navigation";
import { useAddressEntryState } from "@/components/use-address-filter";
import { ListEmpty, ListFact, ListGroup, ListRow, NativeActions, NativeLargeTitle, NativePage, NativeSegmented, useNativeTopBar } from "@/components/native";
import { returnToWork } from "@/components/history-nav";
import { announce } from "@/lib/workflow/toast";
import { groupByDate, withScreen } from "@/lib/workflow/native-mode";
import { roundLabelsHref, roundPaperHref } from "@/lib/workflow/navigation";
import { useNativeMode } from "./use-detail-level";
import { listMarksHead, MarkBox, MarkedButton, markFirst, markOne, MarkRow } from "@/components/list-marks";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { withoutRows } from "@/features/kfid/use-workspace-data";
import { announceRemoved } from "@/lib/workflow/shell-events";
import { removeEach, type BulkOutcome } from "@/lib/kfid/bulk-selection";
import { assigneeValue, groupOptionLabel, groupValue, parseAssigneeValue } from "@/lib/workflow/work-groups";
import { useWorkGroups } from "./use-work-groups";
import { INTERVAL_TITLE } from "@/lib/workflow/interval-tabs";

type PublishedForm = { id: string; name: string };
type Option = { id: string; name: string };
/** Ny driftrond's Formulär: its id, and the words when none is chosen (ärende #22, as Ny kund's "Ange kundens namn först."). */
const ROUND_TEMPLATE_FIELD = "round-template";
const ROUND_TEMPLATE_MISSING = "Välj formulär först.";
/**
 * `hidden`: rounds exist but the person may read none of them (the server decides). `canPlan`: Ny rond; each round's
 * `canEdit`: Ändra and Ta bort (planning rights 2026-10-10, lib/workflow/round-planning.ts); without it `canPlan` applies.
 * `canPlanOthers: false`: the person plans only their own rounds (outside the projects they are responsible for).
 */
type RoundsData = { schedules: (ScheduleView & { canEdit?: boolean })[]; canPlan: boolean; canPlanOthers?: boolean; today: string; hidden?: boolean; /** false: the person may not read rounds at all (canReadRounds) – the permission box. */ canRead?: boolean;
  /** Ej utfört is offered (Cloud only, 2026-10-28); absent in Local and the demo. Each marking is still decided by the server. */ canMarkNotDone?: boolean;
  /** Starta rond makes the round's work order (Cloud only, issue #12); absent in Local and the demo, which keep "Skapa arbetsorder för ronden". */ canStartRound?: boolean;
  /**
   * Ny driftrond i ett steg (2026-12-02): Spara makes the round and its work order (Var and Gäller) – Cloud, the demo and
   * Local. `machines`: a machine in Underhåll can be chosen in Var (Cloud and the demo; Underhåll is Cloud's, a Local file has none).
   */
  oneStep?: { machines: boolean };
  /** Grupper (2026-12-04, Cloud): the person's groups – their rounds are under Mina. */
  myGroups?: string[] };
/** What the page knows besides its rounds (who may plan, the groups, today). */
type RoundsMeta = Omit<RoundsData, "schedules">;
type RoundView = ScheduleView & { canEdit?: boolean };
/**
 * A page of the list (Visa fler, 2026-12-06): the page's rounds, the next page, the chips' counts, the page's numbers over every
 * readable round and the map's pins of the whole choice – from the server in Cloud and the demo, from the file in Local.
 */
type RoundsPage = RoundsMeta & PagedList<RoundView> & { total?: number; counts?: Record<RoundFilter, number>; stats?: RoundStats; pins?: RoundPin[] };
const mayEdit = (data: RoundsMeta, schedule: ScheduleView & { canEdit?: boolean }) => schedule.canEdit ?? data.canPlan;
/** The same view in Cloud (API) and Local (the open file). */
export type RoundsBackend = {
  load: () => Promise<RoundsData>;
  /**
   * Visa fler (2026-12-06): the server answers the list a page at a time (`/api/form-schedules?list=1`) and one round on its own
   * (`?round=`); Cloud and the demo. Without it (Local) the file's rounds are paged here with the same rules.
   */
  pages?: boolean;
  /** `holder` (Ny driftrond i ett steg, 2026-12-02): the new round's work order – its period and place – made with it. */
  save: (input: FormScheduleInput, templateName: string, holder?: RoundHolderInput) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** Ta bort markerade (0.99.27) in Local: every round leaves the file the one before it left, saved once. Without it: `remove`, one at a time. */
  removeMany?: (ids: string[]) => Promise<BulkOutcome>;
  /** Local: the file's customers with their places, for Var (Cloud and the demo read them from the server). */
  customers?: CustomerItem[];
  members?: Option[];
  /**
   * Ej utfört (2026-10-28, etapp 5): record or revoke that an occurrence will not be done. Cloud only – Local and the
   * demo leave them out, so the button is not offered there.
   */
  markNotDone?: (scheduleId: string, occurrence: string, reason: string) => Promise<void>;
  revokeNotDone?: (id: string) => Promise<void>;
  /**
   * Starta rond (2026-12-01, issue #12; Cloud only): the occurrence's work order – the one holding the day, else made now –
   * and the link that starts the protocol in it. Local and the demo keep "Skapa arbetsorder för ronden".
   */
  startRound?: (scheduleId: string, occurrence: string) => Promise<{ href: string }>;
};

export const cloudRoundsBackend: RoundsBackend = {
  load: () => api("/api/form-schedules"),
  pages: true,
  save: async (schedule, _templateName, holder) => { await api("/api/form-schedules", { method: "POST", body: JSON.stringify({ action: "save", schedule, ...(holder ? { holder } : {}) }) }); },
  remove: async (id) => { await api("/api/form-schedules", { method: "POST", body: JSON.stringify({ action: "delete", id }) }); },
  markNotDone: async (scheduleId, occurrence, reason) => { await api("/api/form-schedules", { method: "POST", body: JSON.stringify({ action: "mark_not_done", scheduleId, occurrence, reason }) }); },
  revokeNotDone: async (id) => { await api("/api/form-schedules", { method: "POST", body: JSON.stringify({ action: "revoke_not_done", id }) }); },
  startRound: (scheduleId, occurrence) => api("/api/form-schedules", { method: "POST", body: JSON.stringify({ action: "start_round", scheduleId, occurrence }) }),
};

const STATE: Record<ScheduleOccurrenceState["state"], { label: string; tone: "success" | "warning" | "danger" | "neutral"; icon: typeof CheckCircle2 }> = {
  done: { label: "Utförd", tone: "success", icon: CheckCircle2 }, started: { label: "Påbörjad", tone: "warning", icon: CircleDashed },
  missed: { label: "Missad", tone: "danger", icon: CircleAlert }, due: { label: "I dag", tone: "warning", icon: CalendarClock }, upcoming: { label: "Kommande", tone: "neutral", icon: CalendarClock },
  // Etapp 5 (2026-10-28): Ej utfört is handled (neutral); Utgått leaves the day open – försenad once its time has passed.
  not_done: { label: "Ej utfört", tone: "neutral", icon: CircleSlash }, cancelled: { label: "Utgått", tone: "warning", icon: Ban },
};
/** A chip's look: an utgått day that is late is shown like a missed one. */
const chipState = (occurrence: ScheduleOccurrenceState) => occurrence.state === "cancelled" && occurrence.late ? { ...STATE.cancelled, tone: "danger" as const } : STATE[occurrence.state];
/** The occurrence Ej utfört is offered for on the card: the one to do now, when it has no protocol going. */
const notDoneTarget = (schedule: ScheduleView) => {
  const current = schedule.overview.current;
  return schedule.active && current && current.state !== "started" && !occurrenceHandled(current) ? current : null;
};
const day = (value: string) => formatSwedish(`${value}T12:00:00`, { dateStyle: "medium" });
/**
 * Förhandsvisning (2026-12-20, beslut 2026-12-13): the round shown beside the computer's list (`&round=`). The tablet's app view
 * opens its own screen (`&step=rond&round=`) and Redigera rond is a page (`&roundId=…&edit=1`), so neither is the pane's.
 */
const roundPreviewHref = (id: string) => `/?view=rounds&round=${encodeURIComponent(id)}`;
const roundPaneAccepts = (href: string) => { const params = new URL(href, "http://local").searchParams; return params.has("round") && !params.has("step") && !params.has("edit"); };
/** Where the round is done: the work order that holds it now – its place, customer and project – or "" (2026-10-27 kväll). */
const roundWhere = (schedule: ScheduleView) => {
  const holder = schedule.holder;
  const place = roundWhereLabel(holder);
  return [place, holder?.customerName && holder.customerName !== place ? holder.customerName : "", holder?.projectName].filter(Boolean).join(" · ");
};


/**
 * Driftronder (2026-09-28): recurring rounds of any form – a hydropower station's daily supervision, a standby
 * generator's weekly test run, a pumping station's round. Shows what is due today, what was missed and what comes
 * next; a round is started from its occurrence and the protocol remembers the schedule and the day. Where a round is done is
 * the place of the work order that holds it (2026-10-27 kväll); a round without one shows "Ingen arbetsorder". Who plans a round
 * follows the booking rules (lib/workflow/round-planning.ts; in Local the file's owner); everyone who may read the form
 * starts them. The list has the shared toppvisning (2026-10-31): Mina | Alla (the rounds I am responsible for), chips with
 * counts, a search, the sort and Rader | Kort (lib/workflow/round-list.ts); level 1 on a phone keeps its own Alla | Behöver åtgärd.
 */
const ROUND_SCOPES: readonly WorkListScope[] = ["mine", "all"];
const NO_SCOPES: readonly WorkListScope[] = [];
const ROUND_SORT_OPTIONS = listSortOptions(ROUND_SORTS);
export function FormRounds({ backend = cloudRoundsBackend, revision, personId = "" }: { backend?: RoundsBackend; /** Local: the file's revision, so the view reads the file again after a change. */ revision?: string;
  /** The signed-in person, for Mina and the remembered choices; Local has none (no Mina | Alla). */ personId?: string }) {
  const [confirm, confirmCard] = useConfirm();
  const [localData, setLocalData] = useState<RoundsData | null>(null);
  const [localError, setError] = useState("");
  // `&attention=1` opens the rounds that need attention (dashboard etapp 3, 2026-10-28; lib/url-filters.ts).
  const [filter, setFilter] = useAddressEntryState<RoundFilter>("rounds.filter", "attention", (raw) => raw === "1" ? "attention" : null, "all");
  const prefs = useListPrefs("rounds", personId, { sorts: ROUND_SORTS, scopes: personId ? ROUND_SCOPES : NO_SCOPES, scope: "all" });
  const [query, setQuery] = useEntryState("rounds.q", "");
  // Planning rounds on Lantmäteriet's map (2026-10-04), when the installation has it.
  const mapStatus = useMapStatus();
  const [showMap, setShowMap] = useState(false);
  const native = useNativeMode();
  // Visa fler (2026-12-06): Cloud and the demo page the list on the server; Local pages the file's rounds here with the same rules.
  const paged = Boolean(backend.pages);
  // Level 1 keeps its own Alla | Behöver åtgärd by date; the computer's list has scope, search, the chips and the sort.
  const nativeFilter: "all" | "attention" = filter === "attention" ? "attention" : "all";
  const listQuery: RoundListQuery = native ? { scope: null, filter: nativeFilter, q: "", sort: "due" } : { scope: prefs.scope ?? null, filter, q: query, sort: prefs.sort };
  const remote = usePagedList<RoundView, RoundsPage>(paged ? roundListHref(listQuery) : null, { delayMs: query && !native ? 250 : 0 });
  // Local builds a new backend on every render of the open file, so it is read through a ref, not as a dependency.
  const source = useRef(backend);
  useEffect(() => { source.current = backend; });
  // A change (a save, Ta bort, Ej utfört) reads the list's first page again, and the open round.
  const [oneRevision, setOneRevision] = useState(0);
  const reloadRemote = remote.reload;
  const mutateRemote = remote.mutate;
  /** `removed`: rounds just taken away; they leave the rows shown at once, also those Visa fler had added. */
  const reload = useCallback(async (removed: readonly string[] = []) => {
    if (source.current.pages && removed.length) mutateRemote(withoutRows(removed));
    if (source.current.pages) { setOneRevision((value) => value + 1); await reloadRemote(); return; }
    try { setLocalData(await source.current.load()); setError(""); } catch (issue) { setError((issue as Error).message); }
  }, [reloadRemote, mutateRemote]);
  useEffect(() => { if (!source.current.pages) void reload(); }, [reload, revision]);
  // A few rounds at a time with Visa fler (the fold rule, 2026-11-02); in Local a new choice starts from the top again.
  const [rows, setRows] = useState(ROUND_PAGE);
  const listChoice = `${listQuery.filter}|${listQuery.q}|${listQuery.scope ?? ""}|${listQuery.sort}`;
  const [seenChoice, setSeenChoice] = useState(listChoice);
  if (seenChoice !== listChoice) { setSeenChoice(listChoice); setRows(ROUND_PAGE); }
  const localPage: RoundsPage | null = !paged && localData ? { ...localData, ...roundListPage(localData.schedules, listQuery, { skip: 0, take: rows + 1, size: rows }, { personId, groupIds: localData.myGroups ?? [] }) } : null;
  const listing: RoundsPage | null = paged ? remote.data ?? null : localPage;
  const data: RoundsMeta | null = listing;
  const error = paged ? remote.error : localError;
  const shown = listing?.items ?? [];
  const stats = listing?.stats;
  const roundCount = stats?.rounds ?? 0;
  const pins = listing?.pins ?? [];
  const hasMore = paged ? remote.hasMore : Boolean(localPage?.next);
  const showMore = () => { if (paged) void remote.more(); else setRows((value) => value + ROUND_PAGE); };
  const dueToday = stats?.dueToday ?? 0, missed = stats?.missed ?? 0, missedRounds = stats?.missedRounds ?? 0, notDone = stats?.notDone ?? 0, openFaults = stats?.openFaults ?? 0;
  const nativeShown = shown;
  // Ej utfört (2026-10-28): the occurrence being marked, and the way to record or revoke it (Cloud only).
  const [notDoneFor, setNotDoneFor] = useState<{ schedule: ScheduleView; date: string } | null>(null);
  const canMarkNotDone = Boolean(backend.markNotDone && backend.revokeNotDone && data?.canMarkNotDone);
  const markNotDone = (schedule: ScheduleView, date: string) => setNotDoneFor({ schedule, date });
  const revokeNotDone = async (id: string) => {
    // Spara-regeln (2026-12-02): "Ångra" always undoes at once, so a button that asks first is called Öppna igen.
    if (!(await confirm({ title: "Öppna tillfället igen?", message: "Ej utfört tas bort och tillfället blir öppet igen. Markeringen finns kvar i historiken som ångrad.", confirmLabel: "Öppna igen" }))) return;
    try { await source.current.revokeNotDone?.(id); await reload(); announce("Tillfället är öppet igen."); } catch (issue) { setError((issue as Error).message); }
  };
  const notDoneDialog = <RoundNotDoneDialog target={notDoneFor ? { title: notDoneFor.schedule.title, date: notDoneFor.date } : null} onClose={() => setNotDoneFor(null)}
    onConfirm={async (reason) => {
      if (!notDoneFor) return null;
      try { await source.current.markNotDone?.(notDoneFor.schedule.id, notDoneFor.date, reason); await reload(); announce("Tillfället är markerat Ej utfört"); return null; } catch (issue) { return (issue as Error).message; }
    }} />;
  // Nivå 1 på mobil: Ny rond and Redigera rond are a screen of their own (`&step=ny`, `&step=rond&round=…`), with Avbryt and
  // Spara in the top bar, instead of a view over the list; Bakåt and the browser's back close it.
  const router = useRouter();
  const params = useSearchParams();
  // The round a page opens (Redigera rond, the round's own screen): from the rows shown, else read on its own (Cloud, the demo).
  const wantedRound = native ? (params.get("step") === "rond" ? params.get("round") : null) : params.get("edit") === "1" ? params.get("roundId") : null;
  const [oneRound, setOneRound] = useState<{ id: string; schedule: RoundView | null } | null>(null);
  useEffect(() => {
    if (!paged || !wantedRound) return;
    let active = true;
    api<{ schedule: RoundView | null }>(`/api/form-schedules?round=${encodeURIComponent(wantedRound)}`, { cache: "no-store" }).then(
      (answer) => { if (active) setOneRound({ id: wantedRound, schedule: answer.schedule }); },
      (cause: unknown) => { if (!active) return; if ((cause as { status?: number }).status === 404) setOneRound({ id: wantedRound, schedule: null }); else setError((cause as Error).message); },
    );
    return () => { active = false; };
  }, [paged, wantedRound, oneRevision]);
  const roundById = (id: string | null): RoundView | null => !id ? null : paged ? (oneRound?.id === id ? oneRound.schedule : shown.find((item) => item.id === id) ?? null)
    : localData?.schedules.find((item) => item.id === id) ?? null;
  // Ny rond and Redigera rond are pages of their own on levels 2–3 (plan 1O, 2026-10-11): `&new=1` and
  // `&roundId=…&edit=1`; Avbryt goes back where the person came from, Spara to the list. Level 1 keeps its screens above.
  const roundsHref = "/?view=rounds";
  const formRequested = !native && (params.get("new") === "1" || params.get("edit") === "1");
  const editing: ScheduleView | "new" | null = !native && params.get("new") === "1" ? "new" : !native && params.get("edit") === "1" ? roundById(params.get("roundId")) : null;
  const setEditing = (target: ScheduleView | "new") => router.push(target === "new" ? `${roundsHref}&new=1` : `${roundsHref}&roundId=${encodeURIComponent(target.id)}&edit=1`);
  const roundUrl = (step: "ny" | "rond" | null, id?: string) => { const next = new URLSearchParams(withScreen(params.toString(), step).slice(2)); if (id) next.set("round", id); else next.delete("round"); next.delete("new"); next.delete("edit"); next.delete("roundId"); return `/?${next.toString()}`; };
  const nativeEditing: ScheduleView | "new" | null = !native ? null : params.get("step") === "ny" || params.get("new") === "1" ? "new" : params.get("step") === "rond" ? roundById(params.get("round")) : null;
  // M1: the list has the top bar (‹ Hem, Driftronder); Ny rond and Redigera rond (ScheduleDialog) set their own with Avbryt/Spara.
  useNativeTopBar(native && !nativeEditing ? { title: "Driftronder", back: { label: "Hem" }, add: data?.canPlan ? { label: "Ny driftrond", onClick: () => edit("new"), testId: "native-round-new" } : null } : null);
  const edit = (target: ScheduleView | "new") => native ? router.push(target === "new" ? roundUrl("ny") : roundUrl("rond", target.id)) : setEditing(target);
  const closeScreen = () => returnToWork(roundUrl(null), (address) => router.push(address));
  // Starta rond (issue #12, Cloud): the server gives the occurrence its work order (or the one holding the day), then the protocol opens.
  const [starting, setStarting] = useState(false);
  // The demo answers /api/form-schedules in the browser with the Cloud backend's calls but has no server to make the work
  // order: only a server that says canStartRound gets Starta rond (the demo, 2026-12-01: "Invalid input" on Starta rond).
  const startRound = backend.startRound && data?.canStartRound ? (schedule: ScheduleView) => (date: string) => {
    if (starting) return;
    setStarting(true);
    void (async () => {
      try { const { href } = await source.current.startRound!(schedule.id, date); router.push(href); }
      catch (issue) { announce((issue as Error).message, true); setStarting(false); }
    })();
  } : undefined;
  const remove = async (schedule: ScheduleView): Promise<boolean> => {
    if (!(await confirm({ title: "Ta bort ronden?", message: `${schedule.title} tas bort. Protokoll som redan gjorts finns kvar.`, confirmLabel: "Ta bort", tone: "danger" }))) return false;
    try { await source.current.remove(schedule.id); announceRemoved([schedule.id]); await reload([schedule.id]); announce("Ronden är borttagen"); return true; } catch (issue) { setError((issue as Error).message); return false; }
  };
  // Markera flera (2026-12-21: never a button on each row): the rounds the person may change have a box; Redigera and Ta bort are
  // the list's. Starta, Fortsätt and Ej utfört stay on the round: they are the work itself.
  const list = useListMarks({ items: shown, idOf: (schedule) => schedule.id, nameOf: (schedule) => schedule.title, can: (schedule) => Boolean(data && mayEdit(data, schedule)) });
  const removeMarked = () => list.marked.length === 1 ? remove(list.marked[0]) : list.run({ confirm, noun: ["rond", "ronder"], after: reload,
    question: { title: `Ta bort ${list.marked.length} ronder?`, message: "Protokoll som redan gjorts finns kvar. Det går inte att ångra.", list: markedNames(list.marked.map((schedule) => schedule.title)), confirmLabel: "Ta bort", tone: "danger" },
    work: (ids) => source.current.removeMany ? source.current.removeMany(ids) : removeEach(ids, (id) => source.current.remove(id)) });
  const marksHead = (cards: boolean) => listMarksHead({ marks: list.marks, testId: "rounds", cards, actions: <>
    <MarkedButton icon={Pencil} reason={markOne(list.marked.length, "en rond")} busy={list.busy} onClick={() => setEditing(list.marked[0]!)} testId="round-edit-marked">Redigera</MarkedButton>
    <MarkedButton danger reason={list.marked.length ? null : markFirst("ronder")} busy={list.busy} onClick={() => void removeMarked()} testId="round-remove-marked">Ta bort</MarkedButton>
  </> });
  // Nivå 1 på mobil (2026-10-09): the rounds as rows grouped by the day they are due, the same start and planning.
  // The round's own screen (2026-10-12): start or continue it, change it, and remove it (asks first) – none of that sits in the list's row.
  if (native && nativeEditing) {
    const own = nativeEditing === "new" ? null : nativeEditing;
    const action = own ? roundAction(own, Boolean(startRound)) : null;
    const allowed = !own || (data ? mayEdit(data, own) : false);
    // QR-etiketter från telefonen (2026-10-23): the round's own screen leads to its label sheet, as the card does on a computer.
    const labels = own && backend === cloudRoundsBackend ? roundLabelsHref(own.id) : null;
    // Ej utfört on the round's own screen (2026-10-28): for the occurrence to do now, when it has no protocol going.
    const target = own && canMarkNotDone ? notDoneTarget(own) : null;
    const notDoneRow = own && target ? { date: target.date, onClick: () => markNotDone(own, target.date) } : undefined;
    // Förenkling 0.77.0 (kvar-till-2026-12-31 F, Driftronder): a tap on the round opens the round – start or continue it,
    // its facts – not Redigera rond. Redigera rond is a row of its own there (`&edit=1`) for someone who may change the round.
    const roundScreen = own ? roundUrl("rond", own.id) : "";
    // Rondprotokoll på papper (0.92.0): also from the phone, while the round's form is published.
    const paper = own && backend === cloudRoundsBackend && !own.templateMissing ? roundPaperHref(own.id) : null;
    if (own && !(allowed && params.get("edit") === "1")) return <>{notDoneDialog}<RoundReadOnly schedule={own} action={action} labels={labels} onStart={startRound?.(own)} paper={paper} notice={roundFormNotice(own)} notDone={notDoneRow} edit={allowed ? `${roundScreen}&edit=1` : null} /></>;
    const closeEdit = own ? () => returnToWork(roundScreen, (address) => router.push(address)) : closeScreen;
    return <>{confirmCard}{notDoneDialog}<ScheduleDialog screen schedule={own} backend={backend} planOthers={data?.canPlanOthers} oneStep={own ? undefined : data?.oneStep} onClose={closeEdit} onSaved={() => { closeEdit(); void reload(); }}
      onRemove={own ? () => { void remove(own).then((done) => { if (done) closeScreen(); }); } : undefined} /></>;
  }
  // The page follows the menu (canReadRounds, decided by the server; webbplatskartan 2026-10-25): someone without it gets the
  // one "no permission" box (decision 6, KTR-13). Someone with it, who reads none of the company's rounds (hidden), gets the
  // page without numbers – told so in the list, with Ny driftrond when the server says they may plan.
  if (data?.canRead === false) return native ? <NativePage testId="form-rounds"><NoRoundsAccess native /></NativePage> : <NoRoundsAccess />;
  if (native) return <NativePage testId="form-rounds">
    {confirmCard}
    {notDoneDialog}
    {/* The count says what it counts (QA 2026-10-10: "4 missade" over a list of 2): missed occasions in 30 days, on how many rounds.
        + for a new round, as the other lists at level 1. */}
    <NativeLargeTitle inBar subtitle={data ? `${dueToday} att göra i dag${missed ? ` · ${missed} ${missed === 1 ? "missat tillfälle" : "missade tillfällen"} på ${missedRounds} ${missedRounds === 1 ? "rond" : "ronder"}` : ""}${notDone ? ` · ${notDone} ej utförda` : ""}${openFaults ? ` · ${openFaults} brister utan arbetsorder` : ""}` : "Hämtar ronder…"}
      >Driftronder</NativeLargeTitle>
    <NativeSegmented label="Urval" value={nativeFilter} onChange={setFilter} options={[["all", "Alla"], ["attention", "Behöver åtgärd"]]} testId="round-filter" />
    {error ? <p role="alert" className="notice mt-3 text-destructive">{error}</p> : null}
    {!data ? <p role="status" className="px-4 py-6 text-sm text-muted-foreground">Hämtar ronder…</p>
      : !nativeShown.length ? <ListGroup><ListEmpty>{roundCount ? "Inget behöver åtgärdas." : data.hidden ? (data.canPlan ? "Inga ronder som du får se. Planera en med plusknappen." : "Inga ronder som du får se.") : data.canPlan ? "Inga ronder ännu. Planera en med plusknappen." : "Inga ronder ännu. Du har inte behörighet att planera ronder."}</ListEmpty></ListGroup>
      : <div data-testid="round-list">{groupByDate(nativeShown, (item) => item.active ? item.overview.current?.date ?? item.overview.next ?? null : null, data.today, (item) => item.active && item.overview.current?.state !== "done").map((group) => <ListGroup key={group.key} title={group.label} testId={`native-group-${group.key}`} alignPills>
        {group.items.map((schedule) => { const status = roundStatus(schedule);
          // The pill says the state in one word; its day goes first in the line under the title.
          const [word, ...when] = status.label.split(" "); const short = ["Missad", "Nästa", "Påbörjad"].includes(word) && when.length ? { label: word, tone: status.tone, when: when.join(" ") } : { ...status, when: "" };
          return <ListRow key={schedule.id} type="round" title={schedule.title} href={roundUrl("rond", schedule.id)} testId="round-card"
            subtitle={[short.when, roundFormNotice(schedule) ?? (roundWhereLabel(schedule.holder) || schedule.templateName), schedule.ruleText].filter(Boolean).join(" · ")} pill={{ label: short.label, tone: short.tone }} />; })}
      </ListGroup>)}
        <ShowMore native shown={nativeShown.length} total={listing?.total} hasMore={hasMore} busy={paged && remote.busy} onMore={showMore} testId="round-more" /></div>}
    {mapStatus && pins.length ? <div className="space-y-3 pt-4">
      <Button type="button" variant="outline" aria-pressed={showMap} onClick={() => setShowMap((current) => !current)} data-testid="rounds-show-map"><MapPin />{showMap ? "Dölj kartan" : "Ronderna på karta"}</Button>
      {showMap ? <PlaceMap status={mapStatus} label="Ronderna på karta" points={pins} /> : null}
    </div> : null}
  </NativePage>;
  // Ny driftrond is a page on displays 2 and 3 (plan 1Q): the form is larger than a popup the size of "Nytt instrument"
  // (form, place, who, how often with its weekdays, reminders), so it stays a page in every display (a screen at level 1).
  if (formRequested) return <FormPage title={editing === "new" ? "Ny driftrond" : "Redigera rond"} size="page" back={roundsHref} testId="round-form-page"
    description={editing === "new" && data?.oneStep ? "Välj formulär, ansvarig, hur ofta, var och hur länge ronden gäller. Spara skapar ronden och dess arbetsorder." : "Välj formulär, ansvarig och hur ofta ronden ska göras. Kund och plats följer arbetsordern."}>
    {(form) => editing === "new" && data && !data.canPlan ? <p role="status" className="text-sm text-muted-foreground" data-testid="round-no-permission">Du saknar behörighet att planera ronder.</p> : editing ? <ScheduleDialog page schedule={editing === "new" ? null : editing} backend={backend} planOthers={data?.canPlanOthers} oneStep={editing === "new" ? data?.oneStep : undefined} onClose={form.cancel} onSaved={() => { void reload(); form.done(roundsHref); }} />
      : <p role="status" className="text-sm text-muted-foreground">{(paged ? oneRound?.id === params.get("roundId") : data) ? "Ronden hittades inte." : "Hämtar ronden…"}</p>}
  </FormPage>;
  const roundItem = (schedule: ScheduleView) => <RoundCard key={schedule.id} mark={<MarkBox card marks={list.marks} id={schedule.id} name={schedule.title} />} row={prefs.view !== "cards"} schedule={schedule} canPlan={data ? mayEdit(data, schedule) : false} todayKey={data?.today ?? ""} onStart={startRound?.(schedule)} onEdit={() => setEditing(schedule)}
    onNotDone={canMarkNotDone ? (date) => markNotDone(schedule, date) : undefined} onRevokeNotDone={canMarkNotDone ? (id) => void revokeNotDone(id) : undefined}
    labels={backend === cloudRoundsBackend ? roundLabelsHref(schedule.id) : null}
    paper={backend === cloudRoundsBackend && !schedule.templateMissing ? roundPaperHref(schedule.id) : null} />;
  // Lista med förhandsvisning (2026-12-20): Cloud and the demo on a computer (Local pages its file here and has no Mina | Alla).
  // The pane draws the list's own round – or reads it alone, as Redigera rond does – with the same buttons as its row.
  const pane = (open: ListSplitPane) => {
    const id = new URL(open.href, "http://local").searchParams.get("round") ?? "";
    const known = shown.find((item) => item.id === id) ?? null;
    const draw = (schedule: RoundView) => <RoundPreview open={open} schedule={schedule} canPlan={data ? mayEdit(data, schedule) : false} todayKey={data?.today ?? ""} onStart={startRound?.(schedule)} onEdit={() => setEditing(schedule)}
      onNotDone={canMarkNotDone ? (date) => markNotDone(schedule, date) : undefined}
      labels={backend === cloudRoundsBackend ? roundLabelsHref(schedule.id) : null} paper={backend === cloudRoundsBackend && !schedule.templateMissing ? roundPaperHref(schedule.id) : null} />;
    return known ? draw(known) : <RoundPreviewRead key={id} open={open} id={id} draw={draw} />;
  };
  return <ListSplit list="rounds" enabled={!native && paged} personId={personId} accepts={roundPaneAccepts} pane={pane}><div className="space-y-6" data-testid="form-rounds" data-view={prefs.view} data-scope={prefs.scope}>
    {confirmCard}
    {notDoneDialog}
    <PageHeader title={INTERVAL_TITLE} description={startRound ? "Driftronder är återkommande tillsyn. Varje rond görs i en arbetsorder, som skapas när du startar ronden om den inte redan finns." : "Driftronder är återkommande tillsyn. En arbetsorder samlar ronden under en period. Här startar du dagens rond."}
      actions={<>
        {mapStatus && pins.length ? <Button type="button" variant="outline" aria-pressed={showMap} onClick={() => setShowMap((current) => !current)} data-testid="rounds-show-map"><MapPin />{showMap ? "Dölj kartan" : "Ronderna på karta"}</Button> : null}
        {data?.canPlan ? <Button onClick={() => setEditing("new")} data-testid="round-new"><Plus />Ny driftrond</Button> : null}
      </>} />
    {error ? <p role="alert" className="notice text-destructive">{error}</p> : null}
    <ListFilterBar testId="rounds"
      scope={prefs.scope ? { value: prefs.scope, scopes: ROUND_SCOPES, onChange: prefs.setScope } : undefined}
      chips={{ label: "Urval", chips: ROUND_FILTERS.map((value) => ({ value, label: ROUND_FILTER_LABEL[value], count: listing?.counts?.[value] ?? null })), value: filter, onChange: setFilter, testId: "round-filter" }}
      search={{ label: "Sök rond", placeholder: "Sök rond, formulär, plats eller ansvarig", value: query, onChange: setQuery }}
      sort={{ value: prefs.sort, options: ROUND_SORT_OPTIONS, onChange: prefs.setSort }}
      view={{ value: prefs.view, onChange: prefs.setView }} />
    {!data ? <p role="status" className="text-sm text-muted-foreground">Hämtar ronder…</p> : !shown.length
        ? roundCount && (filter !== "attention" || query.trim() || prefs.scope === "mine") ? <div className="notice">Inget matchar urvalet. Ändra filter eller sökning.</div>
        : <Empty title={roundCount ? "Inget behöver åtgärdas" : data.hidden ? "Inga ronder att visa" : "Inga ronder ännu"} description={roundCount ?"Alla dagens ronder är hanterade, inga är missade och alla brister har en arbetsorder." : data.hidden ? (data.canPlan ? "Du får inte se någon av företagets ronder. Du kan planera en egen." : "Du får inte se någon av företagets ronder.") : data.canPlan ? "Planera en återkommande rond: välj formulär och hur ofta den görs." : "Du har inte behörighet att planera ronder."}>
          {!roundCount && data.canPlan ? <Button onClick={() => setEditing("new")}><Plus />Ny driftrond</Button> : null}
        </Empty>
        // Rader: the shared table edge to edge, as Arbetsordrar (2026-12-12: the rounds read as cards in a card);
        // Kort: the same rounds as cards side by side, as many as the list's width holds.
        : <>
          {prefs.view === "cards"
            ? <div className="@container" data-list-cards="">{marksHead(true)}<ul className="grid gap-3 @xl:grid-cols-2 @4xl:grid-cols-3 @7xl:grid-cols-4" data-testid="round-list">{shown.map(roundItem)}</ul></div>
            : <ListTable label="Driftronder" rowsTestId="round-list" busy={paged && remote.busy} grid="md:grid-cols-[minmax(0,1fr)_auto]" columns={[{ label: "Driftrond" }, LIST_ACTIONS_COLUMN]} marks={marksHead(false)}>{shown.map((schedule) => <MarkRow key={schedule.id} marks={list.marks} id={schedule.id} name={schedule.title}>{roundItem(schedule)}</MarkRow>)}</ListTable>}
          <ShowMore always shown={shown.length} total={listing?.total} hasMore={hasMore} busy={paged && remote.busy} onMore={showMore} testId="round-more" />
        </>}
    {/* Lika är rätt (2026-11-13): nothing between the heading and the toolbar, so the list starts where every other list's
        does – the map (its button is in the header) and the numbers stand under the list. */}
    {mapStatus && showMap && pins.length ? <PlaceMap status={mapStatus} label="Ronderna på karta" points={pins} /> : null}
    {/* No numbers for someone who reads none of the rounds (KTR-13): they would count nothing. */}
    {data?.hidden && !roundCount ? null : <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div className="stat-card rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Att göra i dag</p><p className="mt-1 text-2xl font-semibold tabular-nums">{dueToday}</p></div>
      <div className="stat-card rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Missade senaste 30 dagarna</p><p className={cn("mt-1 text-2xl font-semibold tabular-nums", missed && "text-destructive")}>{missed}</p>{notDone ? <p className="mt-1 text-xs text-muted-foreground" data-testid="round-not-done-count">{notDone} ej utförda</p> : null}</div>
      <div className="stat-card rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Brister utan arbetsorder</p><p className={cn("mt-1 text-2xl font-semibold tabular-nums", openFaults && "text-destructive")} data-testid="round-open-faults">{openFaults}</p></div>
      <div className="stat-card rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Aktiva ronder</p><p className="mt-1 text-2xl font-semibold tabular-nums">{stats?.active ?? 0}</p></div>
    </div>}
  </div></ListSplit>;
}

/** The shared "no permission" box (decision 6): the same title and the way out, without the page's numbers and buttons. */
function NoRoundsAccess({ native = false }: { native?: boolean }) {
  useNativeTopBar(native ? { title: "Driftronder", back: { label: "Hem" } } : null);
  if (native) return <>
    <ListGroup><ListEmpty>Du har inte behörighet till den här sidan.</ListEmpty></ListGroup>
    <NativeActions><Link href="/?view=stats" data-testid="no-permission-home">Till Översikt</Link></NativeActions>
  </>;
  return <div className="space-y-6" data-testid="form-rounds">
    <PageHeader title={INTERVAL_TITLE} />
    <NoPermission />
  </div>;
}

/** The round's own screen at level 1: the way to start it, its facts, and Redigera rond for someone who may change it. */
function RoundReadOnly({ schedule, action, labels, paper = null, notice, notDone, edit = null, onStart }: { schedule: ScheduleView; action: { href: string; label: string; kind: string; date: string } | null; labels: string | null; paper?: string | null; notice: string | null; notDone?: { date: string; onClick: () => void }; edit?: string | null;
  /** Starta rond (issue #12, Cloud): makes the occurrence's work order when none holds the day, then opens the protocol. */ onStart?: (date: string) => void }) {
  useNativeTopBar({ title: schedule.title, back: { label: "Driftronder" } });
  return <NativePage testId="native-round-readonly">
    {action || labels || paper || notice || notDone ? <ListGroup testId="native-round-start">
      {notice ? <RoundFormNoticeRow notice={notice} /> : null}
      {action?.kind === "auto" && onStart ? <ListRow type="round" icon={Play} title={action.label} onClick={() => onStart(action.date)} testId="round-start" />
        : action ? <ListRow type="round" icon={action.kind === "create" ? ClipboardList : Play} title={action.label} href={action.href} testId={action.kind === "create" ? "round-create-order" : "round-start"} /> : null}
      {notDone ? <RoundNotDoneRow {...notDone} /> : null}
      {labels ? <RoundLabelsRow href={labels} /> : null}
      {/* Rondprotokoll på papper (0.92.0): the round's points to tick by hand when the service cannot be reached. */}
      {paper ? <ListRow type="round" icon={Printer} title="Rondprotokoll på papper" subtitle="En PDF med rondens punkter att kryssa för hand" href={paper} testId="round-paper" /> : null}
    </ListGroup> : null}
    <ListGroup>
      <ListFact label="Formulär">{schedule.templateName}</ListFact>
      <ListFact label="Hur ofta">{schedule.ruleText}</ListFact>
      {schedule.overview.usage && schedule.active ? <ListFact label="Gäller">{usageValidityText(schedule.overview.usage)}</ListFact> : null}
      <ListFact label="Plats">{roundWhereLabel(schedule.holder)}</ListFact>
      {schedule.assignedToName ? <ListFact label="Ansvarig">{schedule.assignedToName}</ListFact> : null}
    </ListGroup>
    {edit ? <ListGroup><ListRow type="round" icon={Pencil} title="Redigera rond" subtitle="Formulär, ansvarig, hur ofta och påminnelser" href={edit} testId="round-edit" /></ListGroup> : null}
  </NativePage>;
}

/** 2026-10-24: the round's form is not published (or removed) – this stands where Starta would, on the round's own screen. */
function RoundFormNoticeRow({ notice }: { notice: string }) {
  return <ListRow type="round" icon={CircleAlert} title={notice} subtitle="Ronden kan startas när formuläret publiceras eller byts" testId="round-form-missing" />;
}

/** Ej utfört as a row of the round's own screen at level 1 (2026-10-28): opens the dialog with the required reason. */
function RoundNotDoneRow({ date, onClick }: { date: string; onClick: () => void }) {
  return <ListRow type="round" icon={CircleSlash} title="Ej utfört" subtitle={`Tillfället ${day(date)} görs inte`} onClick={onClick} testId="round-not-done" />;
}

/** The round's QR labels as a row of the round's own screen at level 1 (2026-10-23). */
function RoundLabelsRow({ href }: { href: string }) {
  return <ListRow type="round" icon={QrCode} title="QR-etiketter" subtitle="Skriv ut QR-koder till ronden och punkterna" href={href} testId="round-labels" />;
}

/** A round's status as the card and the phone's row show it. */
function roundStatus(schedule: ScheduleView): { label: string; tone: "success" | "warning" | "danger" | "neutral" } {
  // Vid användning (2026-12-07): the control's own state – godkänd i dag, underkänd, påbörjad or no check – never missed or late.
  if (schedule.overview.usage) return schedule.active ? usageStatus(schedule.overview.usage) : { label: "Pausad", tone: "neutral" };
  const current = schedule.overview.current;
  const today = schedule.overview.today;
  // Någon dag under veckan (issue #12): the occurrence is the week's, so the words say "denna vecka" instead of "i dag".
  const week = ruleAnyDay(schedule.rule);
  const now = week ? "denna vecka" : "i dag";
  if (week && schedule.active && today && !occurrenceHandled(today) && !(current && occurrenceOverdue(current)))
    return { label: today.state === "started" ? "Påbörjad denna vecka" : "Denna vecka", tone: "warning" as const };
  return !schedule.active ? { label: "Pausad", tone: "neutral" as const } : today?.state === "done" ? (schedule.overview.openDeviations ? { label: `Utförd ${now} – brist utan arbetsorder`, tone: "warning" as const } : { label: `Utförd ${now}`, tone: "success" as const }) // Today's occurrence is försenad once the round's klockslag has passed (2026-10-28), and "I dag kl. 07:00" before that.
    // An utgått protocol leaves its day open (2026-10-28): late like a missed one once its time has passed.
    : current && occurrenceOverdue(current) ? { label: current.date === today?.date ? `Förfallen kl. ${schedule.rule.time}` : `Missad ${day(current.date)}`, tone: "danger" as const }
    : today?.state === "not_done" && !current ? { label: "Ej utfört i dag", tone: "neutral" as const }
    : today ? { label: today.state === "started" ? "Påbörjad i dag" : `I dag${schedule.rule.time ? ` kl. ${schedule.rule.time}` : ""}`, tone: "warning" as const } : schedule.overview.next && schedule.overview.nextTaskId ? { label: `Påbörjad ${day(schedule.overview.next)}`, tone: "warning" as const } : { label: schedule.overview.next ? `Nästa ${day(schedule.overview.next)}` : "Avslutad", tone: "neutral" as const };
}

/**
 * What a tap on the round does now: continue a started protocol, start today's (or a missed, or the next) occurrence in the
 * round's work order, or – when no work order holds that day (2026-10-27, punkt 3) – make it first.
 */
const roundAction = (schedule: ScheduleView, auto = false) => {
  const action = roundStartAction(schedule);
  // Ronden är arbetsordern (2026-12-01, issue #12; Cloud): Starta rond makes the round's work order for the day itself
  // ("auto"), so the round starts at once – no separate "Skapa arbetsorder för ronden" first.
  return auto && action?.kind === "create" ? { ...action, kind: "auto" as const, label: schedule.overview.usage ? "Starta kontroll" : schedule.overview.current ? "Starta rond" : "Starta nu" } : action;
};
/** The round's main button is filled (to do now): today's or a missed occurrence, or a usage control's check (always at hand). */
const actionNow = (schedule: ScheduleView) => Boolean(schedule.overview.current || schedule.overview.usage);
type RoundActionView = NonNullable<ReturnType<typeof roundAction>>;

/** Starta rond for an occurrence without a work order (Cloud): a button that makes the work order and opens the protocol. */
function AutoStartButton({ action, onStart, schedule, row }: { row: boolean; action: RoundActionView; onStart: (date: string) => void; schedule: ScheduleView }) {
  return <Button type="button" size="sm" className={row ? "min-w-[15rem]" : undefined} variant={actionNow(schedule) ? "default" : "outline"} onClick={() => onStart(action.date)}
    data-testid={actionNow(schedule) ? "round-start" : "round-start-now"}><Play />{action.label}</Button>;
}

function RoundCard({ row = false, mark, schedule, canPlan, todayKey, onEdit, labels = null, paper = null, onNotDone, onRevokeNotDone, onStart }: { /** Rader: a row of the shared table; otherwise a card. */ row?: boolean; /** The card's box (Markera flera); a row's stands before it. */ mark?: ReactNode; schedule: ScheduleView; canPlan: boolean; todayKey: string; onEdit: () => void;
  /** Starta rond (issue #12, Cloud): makes the occurrence's work order when none holds the day, then opens the protocol. */
  onStart?: (date: string) => void;
  /** QR hör till driftronden (2026-10-22; every Cloud round since 2026-12-03): the round's label sheet – its own label, then its work order's place and the objects under it. */
  labels?: string | null;
  /** Rondprotokoll på papper (0.92.0, Cloud): the round's printable protocol, while its form is published. */
  paper?: string | null;
  /** Ej utfört (2026-10-28, Cloud): mark an occurrence without a protocol going, and revoke a marking. The server decides. */
  onNotDone?: (date: string) => void; onRevokeNotDone?: (id: string) => void }) {
  const today = schedule.overview.today;
  const status = roundStatus(schedule);
  const action = roundAction(schedule, Boolean(onStart));
  const usage = schedule.overview.usage;
  const newCheck = usage ? usageNewCheckHref(schedule) : null;
  const notDoneFor = onNotDone ? notDoneTarget(schedule) : null;
  // The occurrences recorded as Ej utfört in the window, the latest first: reason, who and when (the history).
  const notDoneItems = [...(today?.state === "not_done" ? [today] : []), ...schedule.overview.history.filter((item) => item.state === "not_done")].flatMap((item) => item.notDone ? [{ date: item.date, ...item.notDone }] : []).slice(0, 5);
  // Where the round is done: the work order that holds it now (2026-10-27 kväll) – its place (a temporary place as
  // "Tillfällig: …"), customer and project – or "Ingen arbetsorder".
  const where = roundWhere(schedule);
  // Förenkling 0.77.0: the round's name opens the round – its occurrence to do now, as the main button does; Redigera rond is in the list's head.
  // With Förhandsvisning on (2026-12-20) the name shows the round beside the list instead, and the pane's Öppna opens the occurrence.
  const split = useListSplit();
  const paneHref = roundPreviewHref(schedule.id);
  const openHref = useListPreviewOn() ? paneHref : roundOpenHref(action);
  const name = openHref ? <Link href={openHref} className="hover:underline underline-offset-4" data-testid="round-open">{schedule.title}</Link> : schedule.title;
  const marks = { "data-work-key": paneHref, "data-open-beside": split.openHref === paneHref || undefined };
  const badge = <Badge variant="outline" className={indicatorBadge(status.tone)} data-testid="round-status">{status.label}</Badge>;
  const form = schedule.templateMissing ? <span className={cn("font-medium", indicatorText("warning"))} data-testid="round-form-missing">{roundFormNotice(schedule)}.{canPlan ? <> <button type="button" className="underline underline-offset-4" onClick={onEdit}>Välj ett nytt formulär</button></> : ""}</span> : schedule.templateName;
  const facts = <>
        <p className="mt-1 text-xs text-muted-foreground" data-testid="round-where-line">{form}{where ? ` · ${where}` : ""}</p>
        <p className="mt-1 text-xs text-muted-foreground">{schedule.ruleText}{schedule.assignedToName ? ` · Ansvarig ${schedule.assignedToName}` : ""}</p>
        {/* Vid användning (2026-12-07): what holds now and the latest check – never "missad": the system does not know the use. */}
        {usage && schedule.active ? <p className="mt-1 text-xs text-foreground" data-testid="round-usage-validity">{usageValidityText(usage)}</p> : null}
  </>;
  // Prydliga rader (2026-11-04): in a row the main button has one width and every icon its own place, so the rows line up. A card
  // has the button to the left at its foot and the icons to the right (2026-12-14); where the card is too narrow for both on
  // one line the buttons stand on a line of their own over the icons in every card, never beside them in one and over them in the
  // next (2026-12-21).
  const actions = <div className={row ? "ml-auto flex flex-wrap items-center justify-end gap-2" : "grid gap-3 @md:flex @md:items-center"} data-testid="round-actions">
        <div className={row ? "contents" : "flex flex-wrap items-center gap-2 empty:hidden"}>
        {/* "Planering är bara en planering" (2026-10-07): with nothing due, the next occurrence can be started now; an
            occurrence started ahead stays the next one, with Fortsätt rond, until its protocol is completed (2026-10-07). Without
            a work order that holds the day (2026-10-27, punkt 3) the button makes it first – a year from the day by default; the
            work order chooses its customer and place (an older round's stored ones are the suggestion). */}
        {action?.kind === "auto" && onStart ? <AutoStartButton row={row} action={action} onStart={onStart} schedule={schedule} />
          : action ? <Button asChild size="sm" className={row ? "min-w-[15rem]" : undefined} variant={action.kind === "start" && !actionNow(schedule) ? "outline" : "default"}><Link href={action.href}
          data-testid={action.kind === "create" ? "round-create-order" : action.kind === "continue" ? (schedule.overview.current ? "round-start" : "round-continue") : actionNow(schedule) ? "round-start" : "round-start-now"}>
          {action.kind === "continue" ? <CircleDashed /> : action.kind === "create" ? <ClipboardList /> : <Play />}{action.label}</Link></Button> : null}
        {/* Several checks a day (Vid användning): while one is going, another person can start their own. */}
        {usage?.started.length && newCheck ? <Button asChild size="sm" variant="outline"><Link href={newCheck} data-testid="round-new-check"><Play />Ny kontroll</Link></Button>
          : usage?.started.length && onStart && usage.open ? <Button type="button" size="sm" variant="outline" onClick={() => onStart(usage.today)} data-testid="round-new-check"><Play />Ny kontroll</Button> : null}
        {/* Ej utfört (2026-10-28): the occurrence to do now will not be done – a required reason, no protocol. */}
        {notDoneFor ? <Button type="button" size="sm" variant="outline" onClick={() => onNotDone!(notDoneFor.date)} data-testid="round-not-done"><CircleSlash />Ej utfört</Button> : null}
        </div>
        <div className={cn("flex shrink-0 items-center gap-2", !row && "ml-auto")}>
        {/* Driftrond i arbetsordern (2026-10-27): the round's work orders – the ones holding it for a period (and 0.24.0's per day). */}
        <Button asChild size="icon-sm" variant="ghost" aria-label={`Arbetsordrar för ${schedule.title}`} title="Rondens arbetsordrar"><Link href={`/?view=work_orders&round=${encodeURIComponent(schedule.id)}`} data-testid="round-work-orders"><ClipboardList /></Link></Button>
        {labels ? <Button asChild size="icon-sm" variant="ghost" aria-label={`QR-etiketter för ${schedule.title}`} title="QR-etiketter"><Link href={labels} data-testid="round-labels"><QrCode /></Link></Button> : !row ? null : <span aria-hidden="true" className="size-7 shrink-0" data-testid="round-labels-place" />}
        {/* Rondprotokoll på papper (0.92.0): the round's points to tick by hand when the service cannot be reached. */}
        {paper ? <Button asChild size="icon-sm" variant="ghost" aria-label={`Rondprotokoll på papper för ${schedule.title}`} title="Rondprotokoll på papper"><Link href={paper} data-testid="round-paper"><Printer /></Link></Button> : !row ? null : <span aria-hidden="true" className="size-7 shrink-0" data-testid="round-paper-place" />}
        </div>
      </div>;
  const days = <>
    {schedule.overview.history.length || schedule.overview.upcoming.length ? <ol className={cn("flex flex-wrap gap-1.5", row && "mt-3")} aria-label={`Tillfällen för ${schedule.title}`}>
      {[...schedule.overview.history.slice(0, 10).reverse(), ...(today ? [today] : []), ...schedule.overview.upcoming.slice(0, 3)].map((occurrence) => {
        const state = chipState(occurrence);
        const Icon = state.icon;
        const content = <><Icon className="size-3" />{occurrenceChipDate(occurrence.date, todayKey)}</>;
        // An utgått day opens its protocol (read-only); a starting link only ever continues a protocol that is going.
        const opened = occurrence.taskId ?? occurrence.cancelledTaskId;
        // A card's days have one width, so they stand in straight columns.
        const chip = cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums", !row && "min-w-[4.625rem] justify-center", indicatorBadge(state.tone));
        // A missed day without a protocol can be marked Ej utfört from its chip (2026-10-28).
        const markable = onNotDone && schedule.active && occurrence.state === "missed";
        const hint = occurrence.notDone ? notDoneLine(occurrence.notDone) : state.label;
        return <li key={occurrence.date}>{opened
          ? <Link href={roundHref(schedule, { date: occurrence.date, taskId: opened })} className={cn(chip, "hover:underline")} title={`${state.label} – öppna protokollet`}>{content}<span className="sr-only">{state.label}</span></Link>
          : markable ? <button type="button" className={cn(chip, "hover:underline")} title={`${state.label} – markera Ej utfört`} onClick={() => onNotDone!(occurrence.date)} data-testid="round-chip-not-done">{content}<span className="sr-only">{state.label}, markera Ej utfört</span></button>
          : <span className={chip} title={hint}>{content}<span className="sr-only">{hint}</span></span>}</li>;
      })}
    </ol> : null}
    {notDoneItems.length ? <ul className={cn("space-y-1", row && "mt-2")} aria-label={`Ej utförda tillfällen för ${schedule.title}`} data-testid="round-not-done-history">
      {notDoneItems.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        <span className="min-w-0 break-words"><span className="font-medium text-foreground">{occurrenceChipDate(item.date, todayKey)}</span> · {notDoneLine(item)}</span>
        {onRevokeNotDone ? <button type="button" className="underline underline-offset-4 hover:text-foreground" onClick={() => onRevokeNotDone(item.id)} data-testid="round-not-done-revoke">Öppna igen</button> : null}
      </li>)}
    </ul> : null}
  </>;
  // Rader: a row of the shared table, with the area's icon as every list row (the icon standard); Kort: a card of its own.
  return row ? <div role="row" className="px-4 py-3 transition-colors hover:bg-[var(--surface-hover)]" data-testid="round-card" {...marks}><div role="cell" aria-colspan={2} className="flex items-start gap-3"><AreaIcon area="round" /><div className="min-w-0 flex-1">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 basis-64">
        <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">{name}{badge}</h3>
        {facts}
      </div>
      {actions}
    </div>
    {days}
  </div></div></div>
    // The same build as every other card (ListCard, Arbetsordrar's; 2026-12-21): icon, name on one line with the form under it,
    // arrow where the name opens the round, the status, the facts with their icons – each on its own line in the same order – the days,
    // and the buttons at the foot. The whole card is no link: its name can start a protocol.
    : <li className="workflow-card group flex min-w-0 flex-col gap-3 p-4" data-testid="round-card" {...marks}>
      <div className="flex min-w-0 items-start gap-3">
        {mark}
        <AreaIcon area="round" />
        <div className="min-w-0 flex-1"><h3 className="truncate text-sm font-semibold" title={schedule.title} data-card-title="">{name}</h3>
          <p className={cn("mt-0.5 text-xs text-muted-foreground", !schedule.templateMissing && "truncate")} title={schedule.templateMissing ? undefined : schedule.templateName}>{form}</p></div>
        {openHref ? <Link href={openHref} aria-hidden="true" tabIndex={-1} className="mt-1 shrink-0"><RowChevron /></Link> : null}
      </div>
      <div className="flex min-w-0 flex-wrap">{badge}</div>
      <ListCardFacts facts={[
        { icon: Repeat, label: "Hur ofta", value: schedule.ruleText, title: schedule.ruleText },
        { icon: MapPin, label: "Var", value: <span data-testid="round-where-line">{where || "Ingen plats"}</span>, title: where || undefined },
        { icon: UserRound, label: "Ansvarig", value: schedule.assignedToName || "Inte tilldelad" },
        usage && schedule.active ? { icon: Clock, label: "Gäller", value: <span className="text-foreground" data-testid="round-usage-validity">{usageValidityText(usage)}</span> } : null,
      ]} />
      {days}
      <div className="@container mt-auto">{actions}</div>
    </li>;
}

/** What the round's name opens without the preview: its occurrence to do now (Förenkling 0.77.0); nothing while a work order must be made first. */
const roundOpenHref = (action: ReturnType<typeof roundAction>) => action && action.kind !== "create" && action.kind !== "auto" ? action.href : null;

/** A round the list has not read (an older address, a later page): read alone, as Redigera rond reads it; the server decides. */
function RoundPreviewRead({ open, id, draw }: { open: ListSplitPane; id: string; draw: (schedule: RoundView) => ReactNode }) {
  const { data, error } = usePreview<{ schedule: RoundView | null }>(`/api/form-schedules?round=${encodeURIComponent(id)}`);
  if (data?.schedule) return <>{draw(data.schedule)}</>;
  return <ListPreviewPane kind="Driftrond" title="Driftrond" focusKey={open.focusKey} onClose={open.onClose} testId="round-pane"
    error={error || (data ? "Ronden hittades inte." : undefined)} loading={data || error ? undefined : "Hämtar ronden…"} />;
}

/**
 * The pane beside the list (2026-12-20): what the row shows in one place – the status, the next occurrence, how often, who is
 * responsible, the form and where – with the occurrences and their protocols, and the row's own buttons. Öppna is what the round's
 * name opens without the preview: the occurrence to do now.
 */
function RoundPreview({ open, schedule, canPlan, todayKey, onStart, onEdit, onNotDone, labels, paper }: { open: ListSplitPane; schedule: ScheduleView; canPlan: boolean; todayKey: string;
  onStart?: (date: string) => void; onEdit: () => void; onNotDone?: (date: string) => void; labels: string | null; paper: string | null }) {
  const status = roundStatus(schedule);
  const action = roundAction(schedule, Boolean(onStart));
  const usage = schedule.overview.usage;
  const notDoneFor = onNotDone ? notDoneTarget(schedule) : null;
  const today = schedule.overview.today;
  const occurrences = [...schedule.overview.upcoming.slice(0, 3).reverse(), ...(today ? [today] : []), ...schedule.overview.history.slice(0, 10)];
  const where = roundWhere(schedule);
  const controls = <div className="flex flex-wrap items-center gap-2" data-testid="round-pane-actions">
    {action?.kind === "auto" && onStart ? <AutoStartButton row={false} action={action} onStart={onStart} schedule={schedule} />
      : action ? <Button asChild size="sm" variant={action.kind === "start" && !actionNow(schedule) ? "outline" : "default"}><Link href={action.href} data-testid="round-pane-start">
        {action.kind === "continue" ? <CircleDashed /> : action.kind === "create" ? <ClipboardList /> : <Play />}{action.label}</Link></Button> : null}
    {notDoneFor ? <Button type="button" size="sm" variant="outline" onClick={() => onNotDone!(notDoneFor.date)} data-testid="round-pane-not-done"><CircleSlash />Ej utfört</Button> : null}
    {canPlan ? <Button type="button" size="sm" variant="outline" onClick={onEdit} data-testid="round-pane-edit"><Pencil />Redigera</Button> : null}
    <Button asChild size="sm" variant="ghost"><Link href={`/?view=work_orders&round=${encodeURIComponent(schedule.id)}`}><ClipboardList />Arbetsordrar</Link></Button>
    {labels ? <Button asChild size="sm" variant="ghost"><Link href={labels}><QrCode />QR-etiketter</Link></Button> : null}
    {paper ? <Button asChild size="sm" variant="ghost"><Link href={paper}><Printer />Rondprotokoll på papper</Link></Button> : null}
  </div>;
  return <ListPreviewPane kind="Driftrond" title={schedule.title} href={roundOpenHref(action) ?? undefined} focusKey={open.focusKey} onClose={open.onClose} testId="round-pane"
    badges={<Badge variant="outline" className={indicatorBadge(status.tone)} data-testid="round-pane-status">{status.label}</Badge>} controls={controls}
    facts={[
      { label: "Nästa tillfälle", value: schedule.overview.next ? day(schedule.overview.next) : schedule.active ? "Inget planerat" : "–" },
      { label: "Hur ofta", value: schedule.ruleText || "–" },
      { label: "Ansvarig", value: schedule.assignedToName || "Ingen" },
      { label: "Formulär", value: schedule.templateMissing ? <span className={indicatorText("warning")}>{roundFormNotice(schedule)}</span> : schedule.templateName || "–" },
      { label: "Var", value: where || "Ingen arbetsorder" },
      usage && schedule.active ? { label: "Gäller", value: usageValidityText(usage) } : null,
    ]}>
    <PreviewRows title="Tillfällen" testId="round-pane-occurrences" rows={occurrences.map((occurrence) => {
      const opened = occurrence.taskId ?? occurrence.cancelledTaskId;
      return { id: occurrence.date, name: occurrenceChipDate(occurrence.date, todayKey), note: occurrence.notDone ? notDoneLine(occurrence.notDone) : undefined, value: chipState(occurrence).label,
        href: opened ? roundHref(schedule, { date: occurrence.date, taskId: opened }) : undefined };
    })} />
  </ListPreviewPane>;
}

/** The round editor's cards (2026-10-30); the test ids are the old framed parts', so the tests still find them. */
const ROUND_SECTIONS = {
  ronden: { title: "Ronden", icon: FileText, testId: undefined },
  "hur-ofta": { title: "Hur ofta", icon: CalendarClock, testId: "round-how-often" },
  var: { title: "Var och hur länge", icon: MapPin, testId: "round-where-validity" },
  paminnelser: { title: "Påminnelser", icon: Bell, testId: "round-reminders" },
} as const;

/**
 * Plans or changes a round: the form, its name, who is responsible and how often (2026-10-27 kväll: "Ronden är framför
 * allt tidsreglerna som ställs in – kund och plats hänger med från arbetsordern"). No customer, place, temporary place or
 * project: they are the work order's that holds the round. "Hur ofta" is RoundRuleFields.
 */
export function ScheduleDialog({ schedule, initial, heading, backend, onClose, onSaved, screen = false, start, notice = null, labels = null, onRemove, page = false, planOthers, notDone, oneStep }: { schedule: ScheduleView | null;
  /**
   * Ny driftrond i ett steg (2026-12-02; Cloud, the demo and Local): a new round also asks Var and Gäller, and Spara makes
   * the round and its work order together. `machines`: Var offers a machine in Underhåll (not in Local, which has no Underhåll).
   */
  oneStep?: { machines: boolean };
  /** The form's fields and actions only, inside a FormPage (the Driftronder page's Ny rond / Redigera rond, plan 1O). */
  page?: boolean;
  /** false: the person plans only their own rounds (outside the projects they are responsible for); a line says so. */
  planOthers?: boolean;
  /** Nivå 1 på mobil: drawn as a screen of its own with Avbryt and Spara in the top bar instead of a view. */
  screen?: boolean;
  /** Level 1, the round's own screen: the way to start or continue it, and Ta bort (which asks first) at the foot. */
  start?: { label: string; href: string }; onRemove?: () => void;
  /** Level 1, the round's own screen: Ej utfört for the occurrence to do now (2026-10-28, Cloud). */
  notDone?: { date: string; onClick: () => void };
  /** Level 1, the round's own screen: why the round cannot be started (its form is not published), in Starta's place. */
  notice?: string | null;
  /** Level 1, the round's own screen: its QR label sheet (2026-10-23), beside the way to start it. */
  labels?: string | null;
  /** A new round already filled in – "Upprepa kontrollen" from a completed protocol (2026-10-06). */
  initial?: FormScheduleInput; heading?: string; backend: RoundsBackend; onClose: () => void; onSaved: () => void }) {
  const [forms, setForms] = useState<PublishedForm[]>([]);
  const [members, setMembers] = useState<Option[]>(backend.members ?? []);
  // Grupper (2026-12-04): Cloud only – Local and the demo have none.
  const workGroups = useWorkGroups(backend === cloudRoundsBackend);
  const today = useMemo(() => swedishDayKey(new Date()), []);
  const [draft, setDraft] = useState<FormScheduleInput>(() => schedule
    ? { id: schedule.id, version: schedule.version, title: schedule.title, templateId: schedule.templateId, assignedToUserId: schedule.assignedToUserId, assignedToName: schedule.assignedToName, assignedGroupId: schedule.assignedGroupId ?? null, active: schedule.active, rule: schedule.rule, reminders: schedule.reminders }
    : initial ? { ...initial } : { title: "", templateId: "", assignedToUserId: null, assignedToName: "", active: true, rule: { frequency: "DAILY", interval: 1, weekdays: [], startDate: today, endDate: "" }, reminders: { ...defaultScheduleReminders } });
  const [error, setError] = useState("");
  // Whether the person has chosen in Hur ofta themselves (then a form's suggestion never overrides it).
  const [ruleTouched, setRuleTouched] = useState(false);
  const [templateError, setTemplateError] = useState("");
  const [busy, setBusy] = useState(false);
  // Var and Gäller (2026-12-02): where the round's work order is done and how long it holds – from the round's first day.
  const withHolder = Boolean(oneStep) && !schedule;
  const [where, setWhere] = useState<WhereValue>({ customerId: null, facilityId: null, machinePartId: null });
  const [validity, setValidity] = useState<{ mode: RoundValidity; to: string }>({ mode: "open", to: "" });
  // Local brings the file's customers; Cloud and the demo read them from the server.
  const served = useCustomerOptions(withHolder && !backend.customers);
  const customers = backend.customers ?? served;
  const holderPeriod = roundValidityPeriod(draft.rule.startDate, validity, draft.rule.endDate);
  useEffect(() => {
    api<{ forms: PublishedForm[] }>("/api/forms").then((result) => setForms(result.forms)).catch(() => setForms([]));
    if (!backend.members) api<{ members?: Option[] }>("/api/workflow-tasks?members=only").then((result) => setMembers(result.members ?? [])).catch(() => undefined);
  }, [backend.members]);
  // A refusal before saving is told where the person is (a toast) and stays under the form; the field it is about is marked and
  // gets focus – the same as Ny kund (ärende #22: Spara rond without a form seemed to do nothing).
  const refuse = (text: string, fieldId?: string) => {
    setError(fieldId === ROUND_TEMPLATE_FIELD ? "" : text);
    announce(text, true);
    if (fieldId) window.document.getElementById(fieldId)?.focus();
  };
  const save = async () => {
    // The form first: without it the schema's own (English) message must never reach the person (R2-KTR-04).
    if (!draft.templateId) { setTemplateError(ROUND_TEMPLATE_MISSING); refuse(ROUND_TEMPLATE_MISSING, ROUND_TEMPLATE_FIELD); return; }
    const parsed = formScheduleInputSchema.safeParse({ ...draft, title: draft.title.trim() || forms.find((form) => form.id === draft.templateId)?.name || "" });
    if (!parsed.success) { refuse("Kontrollera uppgifterna: namn, datum och tider."); return; }
    const periodError = withHolder ? roundPeriodError(holderPeriod) : null;
    if (periodError) { refuse(validity.mode === "date" && !validity.to ? "Välj till vilket datum ronden gäller." : periodError, validity.mode === "date" && !validity.to ? "round-validity-to" : undefined); return; }
    setBusy(true); setError("");
    try {
      await backend.save(parsed.data, forms.find((form) => form.id === parsed.data.templateId)?.name ?? "", withHolder ? { ...holderPeriod, ...where } : undefined);
      announce(withHolder ? "Driftronden och dess arbetsorder är sparade" : "Rond sparad"); onSaved();
    } catch (issue) { setError((issue as Error).message); } finally { setBusy(false); }
  };
  // Labels above their fields, one rule for the whole dialog (2026-09-30: "Frekvens" stood beside its field).
  const label = "grid content-start gap-1.5 text-xs font-medium text-muted-foreground";
  const reminders = draft.reminders ?? defaultScheduleReminders;
  const title = heading ?? (schedule ? "Redigera rond" : "Ny rond");
  useNativeTopBar(screen ? { title, cancel: { onClick: onClose }, save: { busy, onClick: () => void save() } } : null);
  // Separate cards like every other edit page (2026-10-30: "Ny driftrond lägger allt i ett stort kort"): Ronden, Hur
  // ofta and Påminnelser, each a FormPanel with its icon. The app look (level 1) keeps its one group with framed parts.
  const native = useNativeMode() || screen;
  const section = (key: keyof typeof ROUND_SECTIONS, children: ReactNode) => {
    const { title: sectionTitle, icon, testId } = ROUND_SECTIONS[key];
    if (!native) return <FormPanel title={sectionTitle} icon={icon} testId={testId}><div className="grid gap-4 sm:grid-cols-2">{children}</div></FormPanel>;
    if (!testId) return <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
    return <fieldset className="field-group grid gap-4 rounded-lg border p-4" data-testid={testId}><legend className="px-1 text-xs font-semibold">{sectionTitle}</legend>{children}</fieldset>;
  };
  const fields = <>
    <div className={native ? "grid gap-4" : "space-y-5"} data-testid="round-dialog">
      {section("ronden", <>
      <label className={cn(label, "sm:col-span-2")}>Formulär<select id={ROUND_TEMPLATE_FIELD} className="form-select" value={draft.templateId} aria-invalid={templateError ? true : undefined} aria-describedby={templateError ? `${ROUND_TEMPLATE_FIELD}-error` : undefined}
        onChange={(event) => {
          if (event.target.value) setTemplateError("");
          // Vid användning (release B): a built-in check before use suggests it in Hur ofta, until the person has chosen a rhythm themselves.
          const usage = BUILTIN_ROUND_USAGE[event.target.value];
          const { usage: _suggested, ...calendar } = draft.rule;
          void _suggested;
          const rule = schedule || ruleTouched ? draft.rule : usage ? applySchedulePreset({ ...draft.rule, usage }, "usage") : calendar;
          setDraft({ ...draft, templateId: event.target.value, title: draft.title || forms.find((form) => form.id === event.target.value)?.name || "", rule });
        }}><option value="">Välj formulär</option>{forms.map((form) => <option key={form.id} value={form.id}>{form.name}</option>)}</select>
        {/* The field's own problem under it in red, as the shared Field shows it (features/kfid/ui.tsx). */}
        {templateError ? <span id={`${ROUND_TEMPLATE_FIELD}-error`} className="text-xs leading-5 font-normal text-destructive" data-testid={`${ROUND_TEMPLATE_FIELD}-error`}>{templateError}</span> : null}</label>
      <label className={cn(label, "sm:col-span-2")}>Namn på ronden<Input value={draft.title} maxLength={200} placeholder="Till exempel Tillsyn Forsen kraftstation" onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
      {/* No customer, place, temporary place or project on the round (2026-10-27 kväll): the work order that holds it brings them. */}
      {withHolder ? null : <p className="text-xs text-muted-foreground sm:col-span-2" data-testid="round-place-note">{schedule?.holder ? `Kund och plats följer arbetsordern ${schedule.holder.title?.trim() || ""}: ${roundWhereLabel(schedule.holder) || "ingen plats vald"}.` : "Kund och plats följer arbetsordern som håller ronden."}</p>}
      {/* Grupper (2026-12-04): a person or a group (Cloud); the group's members get the round's work orders and reminders. */}
      <label className={label}>Ansvarig (valfritt)<select className="form-select" data-testid="round-assignee" value={assigneeValue(draft)} onChange={(event) => {
        const chosen = parseAssigneeValue(event.target.value);
        const group = chosen.groupId ? workGroups.groups.find((item) => item.id === chosen.groupId) : undefined;
        const member = members.find((item) => item.id === chosen.userId);
        setDraft({ ...draft, assignedToUserId: member?.id ?? null, assignedGroupId: group?.id ?? null, assignedToName: group?.name ?? member?.name ?? "" });
      }}><option value="">Ingen</option>{members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
        {workGroups.groups.length ? <optgroup label="Grupper">{workGroups.groups.map((group) => <option key={group.id} value={groupValue(group.id)}>{groupOptionLabel(group)}</option>)}</optgroup> : null}</select>{planOthers === false ? <span className="font-normal" data-testid="round-own-only">Du planerar ronder åt dig själv. Ronder åt andra planeras av en administratör eller projektansvarig.</span> : null}</label>
      </>)}
      {section("hur-ofta", <div className="grid gap-4 sm:col-span-2">
        <RoundRuleFields rule={draft.rule} today={today} onChange={(rule) => { setRuleTouched(true); setDraft((current) => ({ ...current, rule })); }}
          holder={schedule?.holder && !schedule.holder.occurrence ? schedule.holder : null} />
      </div>)}
      {/* Var och Gäller (2026-12-02): the round's work order is made with the round – where it is done (a customer's place
          or a machine in Underhåll) and from the round's first day Tills vidare or till ett datum. */}
      {withHolder ? section("var", <>
        <WhereField id="round-holder" value={where} onChange={setWhere} customers={customers} machines={Boolean(oneStep?.machines)} search={!backend.customers} />
        <div className="grid content-start gap-1.5 sm:col-span-2"><span className="text-xs font-medium text-muted-foreground">Gäller</span>
          <div className="flex flex-wrap items-center gap-3">
            <Segmented label="Gäller" value={validity.mode} testId="round-validity" onChange={(mode) => setValidity((current) => ({ mode, to: current.to || (mode === "date" ? roundValidityPeriod(draft.rule.startDate, { mode: "open" }).to : "") }))}
              options={ROUND_VALIDITY.map((item) => ({ value: item.id, label: item.label }))} />
            {validity.mode === "date" ? <Input id="round-validity-to" type="date" className="w-44" aria-label="Gäller till och med" value={validity.to} min={draft.rule.startDate} data-testid="round-validity-date" onChange={(event) => setValidity({ mode: "date", to: event.target.value })} /> : null}
          </div>
          <span className="text-xs font-normal text-muted-foreground" data-testid="round-validity-period">Arbetsordern gäller {holderPeriod.from}–{holderPeriod.to || "…"}{validity.mode === "open" && !draft.rule.endDate ? ", fem år i taget. Sedan skapas nästa period på samma plats." : "."}</span>
        </div>
      </>) : null}
      {/* Reminders (2026-09-30): the bell in the top bar, and an e-mail, to the responsible person – or the admins.
          Aktiv stands first: a paused round sends none. */}
      {section("paminnelser", <div className="grid gap-2 sm:col-span-2">
        <CheckboxRow className="inline-flex touch:min-h-11" checked={draft.active} onCheckedChange={(value) => setDraft({ ...draft, active: value === true })} label="Aktiv" />
        {/* Vid användning (2026-12-07): no planned days, so nothing to remind about – the check is made when the equipment is to be used. */}
        {draft.rule.usage ? <p className="text-xs text-muted-foreground" data-testid="round-usage-reminders">En kontroll vid användning har inga påminnelser. Den görs när utrustningen ska användas och missas aldrig de dagar den inte används.</p> : <>
        <CheckboxRow className="inline-flex" checked={reminders.bell} onCheckedChange={(value) => setDraft({ ...draft, reminders: { ...reminders, bell: value === true } })} label="Notis i klockan när ronden ska göras och om den missas" />
        <CheckboxRow className="inline-flex" checked={reminders.email} onCheckedChange={(value) => setDraft({ ...draft, reminders: { ...reminders, email: value === true } })} label="E-post samma morgon som ronden ska göras" />
        <p className="text-xs text-muted-foreground">Går till {draft.assignedToName || "företagets administratörer, eftersom ingen ansvarig är vald"}.</p></>}
      </div>)}
    </div>
    {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
  </>;
  if (screen) return <div className="native-page native-screen pb-4" data-testid="native-round-form">
    {start || labels || notice || notDone ? <ListGroup testId="native-round-start">
      {notice ? <RoundFormNoticeRow notice={notice} /> : null}
      {start ? <ListRow type="round" icon={Play} title={start.label} href={start.href} testId="round-start" /> : null}
      {notDone ? <RoundNotDoneRow {...notDone} /> : null}
      {labels ? <RoundLabelsRow href={labels} /> : null}
    </ListGroup> : <div className="h-3" aria-hidden="true" />}
    <div className="native-group p-4">{fields}</div>
    {onRemove ? <NativeActions><Button type="button" variant="ghost" className="text-destructive" onClick={onRemove} data-testid="round-remove"><Trash2 />Ta bort ronden</Button></NativeActions> : null}
  </div>;
  const body = <>
    {fields}
    <DialogActions className="mt-5" cancel={{ onClick: onClose }} primary={{ label: "Spara rond", busy, busyLabel: "Sparar…", onClick: () => void save() }} />
  </>;
  if (page) return body;
  // "Upprepa kontrollen" on a finished protocol opens it as a dialog over the protocol (the protocol cannot be left half-way).
  // Larger than the popup ceiling (Popupstorlek, 2026-10-13): a page over the protocol on displays 2 and 3 (the
  // protocol stays mounted under it), a screen at level 1.
  return <DialogPage pageKey="upprepa" size="page" panelTitle={false} open onOpenChange={(open) => { if (!open) onClose(); }} title={title}>{body}</DialogPage>;
}
