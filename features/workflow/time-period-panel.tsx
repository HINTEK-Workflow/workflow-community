"use client";

import { useState } from "react";
import { BellRing, CalendarCheck, CalendarOff, Check, Clock3, RotateCcw, Send, Undo2, User } from "lucide-react";
import { AreaIcon } from "@/components/area-icon";
import { ListCard, ListCardGrid, ListFilterBar, useListPrefs } from "@/components/list-filter-bar";
import { listSearchMatches } from "@/lib/list-filter";
import { Button } from "@/components/ui/button";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { PeriodStepper } from "@/components/ui/period-stepper";
import { ListEmpty, ListGroup, ListRow, NativeActions } from "@/components/native";
import { api } from "@/features/kfid/api";
import { useWorkspaceData } from "@/features/kfid/use-workspace-data";
import { useConfirm } from "@/features/kfid/confirm";
import { DialogActions, Field, ListPanel, Modal, Panel, ShowMore } from "@/features/kfid/ui";
import { indicatorBadge, indicatorText } from "@/features/workflow/indicator-tone";
import { cn } from "@/lib/utils";
import { announce } from "@/lib/workflow/toast";
import { addPeriods, submitWarning, TIME_PERIOD_LABELS, TIME_PERIOD_NOTE_MAX, TIME_PERIOD_TONES, type MonthGap, type TimePeriodAction, type TimePeriodView } from "@/lib/workflow/time-periods";

/**
 * Månadens tid (2026-10-30): the person sends in their month, an approver (admin or the Teamet right) approves it or
 * sends it back with a note, and may open an approved month again. The rules and the lock are the server's
 * (lib/workflow/time-periods-server.ts); the demo answers the same (features/demo/demo-time-periods.ts). Cloud only: the Local
 * edition has one user and no approval, so Tid does not show this there.
 * `part`: "mine" (my month and Skicka in, on Min tid) or "team" (one row per person and month with Godkänn and Påminn, on Teamet;
 * beslut 13, 2026-11-01). The table's columns follow the card's own width (container query), so it is rows of two lines at 390 px.
 */
type Person = { userId: string; name: string; status: TimePeriodView; note: string; hours: number; submittedAt: string | null; decidedAt: string | null; decidedBy: string | null; mine: boolean; canDecide: boolean; absenceDays: number; remindedToday: boolean };
type Answer = { period: string; label: string; current: string; me: Person & { running: boolean; selfApproves: boolean; gap: MonthGap | null }; canApprove: boolean; people: Person[] | null };
/** What can be done to a person's month; Påminn changes no status, so it is not one of the month's actions. */
type RowAction = TimePeriodAction | "remind";
type Asking = { person: Person; actions: RowAction[] };

const hours = (value: number) => `${value.toLocaleString("sv-SE", { maximumFractionDigits: 2 })} h`;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const pillOf = (status: TimePeriodView) => ({ label: TIME_PERIOD_LABELS[status], tone: TIME_PERIOD_TONES[status] });
const days = (value: number) => (value ? `${value.toLocaleString("sv-SE", { maximumFractionDigits: 1 })} ${value === 1 ? "dag" : "dagar"}` : "–");
/** Godkänn tid shows this many people at a time, with Visa fler. */
const PEOPLE_PAGE = 25;
const LIST_SORTS = ["name"] as const;
const ACTION_LABEL: Record<RowAction, string> = { submit: "Skicka in", approve: "Godkänn", return: "Skicka tillbaka", reopen: "Öppna igen", remind: "Påminn" };

function StatusPill({ status }: { status: TimePeriodView }) {
  return <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-xs font-semibold", indicatorBadge(TIME_PERIOD_TONES[status]))} data-testid="time-period-status">{TIME_PERIOD_LABELS[status]}</span>;
}

/** What the person's own month says under the status. */
function ownLine(me: Answer["me"]) {
  if (me.status === "SUBMITTED") return "Väntar på godkännande.";
  if (me.status === "APPROVED") return me.decidedBy && !me.selfApproves ? `Godkänd av ${me.decidedBy}.` : "Godkänd.";
  if (me.status === "RETURNED") return me.note ? `Tillbakaskickad: ${me.note}` : "Tillbakaskickad. Rätta och skicka in igen.";
  if (me.note) return `Öppnad igen: ${me.note}`;
  return me.selfApproves ? "Godkänns direkt när du skickar in." : "Skicka in när månaden är klar.";
}
/** Why Skicka in cannot be used, or null. */
function submitBlock(data: Answer) {
  const me = data.me;
  if (me.status === "SUBMITTED" || me.status === "APPROVED") return "Månaden är redan inskickad.";
  if (data.period > data.current) return "Månaden har inte börjat.";
  if (me.running) return "Stoppa tiden som går först.";
  return null;
}

export function TimePeriodPanel({ native = false, part, onChanged }: { native?: boolean; part: "mine" | "team"; onChanged?: () => void }) {
  const [period, setPeriod] = useState<string | null>(null);
  const key = `/api/time-periods${period ? `?period=${period}` : ""}`;
  const read = useWorkspaceData<Answer>(key, (signal) => api<Answer>(key, { signal }), { keepPrevious: true });
  const data = read.data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [asking, setAsking] = useState<Asking | null>(null);
  const [note, setNote] = useState("");
  const [confirm, confirmElement] = useConfirm();
  // Godkänn tid in the lists' pattern (Teamet, 2026-12-16).
  const [status, setStatus] = useState<TimePeriodView | "all">("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"name" | "status" | "hours">("name");
  const [limit, setLimit] = useState(PEOPLE_PAGE);
  const prefs = useListPrefs("time-period-team", "", { sorts: LIST_SORTS });
  const view = prefs.view;
  const setView = prefs.setView;
  // Nothing until the month is read; a refusal (no Cloud, no access) shows nothing either.
  if (!data) return null;
  const showMine = part === "mine";
  const showTeam = part === "team" && data.canApprove && data.people;
  if (!showMine && !showTeam) return null;

  async function act(action: RowAction, person: Person | null, text = "") {
    setBusy(true); setError("");
    try {
      const result = await api<{ message: string }>("/api/time-periods", { method: "POST", body: JSON.stringify({ action, period: data!.period, ...(person && !person.mine ? { userId: person.userId } : {}), note: text }) });
      announce(result.message);
      setAsking(null); setNote("");
      await read.reload();
      onChanged?.();
      return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Det gick inte att spara."); return false; }
    finally { setBusy(false); }
  }
  // PL8: before Skicka in, what is missing – in one sentence, and the person decides.
  async function submit() {
    const warning = submitWarning(data!.me.hours, data!.me.gap);
    if (warning && !(await confirm({ title: `Skicka in ${data!.label}?`, message: warning, confirmLabel: "Skicka ändå" }))) return;
    await act("submit", null);
  }
  const ask = (person: Person, actions: RowAction[]) => { setError(""); setNote(""); setAsking({ person, actions }); };
  // Påminn: a month not sent in, not one's own, not one that has not begun. The server checks the same.
  const remindable = (person: Person) => data!.canApprove && !person.mine && data!.period <= data!.current && (person.status === "OPEN" || person.status === "RETURNED");
  const choices = (person: Person): RowAction[] => remindable(person) ? (person.remindedToday ? [] : ["remind"]) : !person.canDecide ? [] : person.status === "SUBMITTED" ? ["approve", "return"] : person.status === "APPROVED" ? ["reopen"] : [];
  const blocked = submitBlock(data);
  const move = (step: number) => setPeriod(addPeriods(data.period, step));
  const atCurrent = data.period >= data.current;
  const errorLine = error && !asking ? <p role="alert" className={cn("rounded-lg border p-3 text-sm", indicatorBadge("danger"))}>{error}</p> : null;

  // Skicka tillbaka and Öppna igen need a note; on the phone a row opens the same box with Godkänn too.
  const needsNote = asking ? asking.actions.some((action) => action === "return" || action === "reopen") : false;
  const primary = asking?.actions[0];
  const secondary = asking?.actions[1];
  const dialog = <Modal open={Boolean(asking)} onOpenChange={(open) => { if (!open) setAsking(null); }} title={asking ? `${asking.person.name}, ${data.label}` : ""} size="compact">
    {asking ? <div className="space-y-3" data-testid="time-period-dialog">
      <p className="flex items-center gap-2 text-sm"><StatusPill status={asking.person.status} /><span>{hours(asking.person.hours)}</span>{asking.person.absenceDays ? <span className="text-muted-foreground">Frånvaro {days(asking.person.absenceDays)}</span> : null}</p>
      {needsNote ? <Field id="time-period-note" label={primary === "reopen" ? "Varför öppnas månaden?" : secondary === "return" ? "Kommentar (krävs för Skicka tillbaka)" : "Varför skickas tiden tillbaka?"} value={note} onChange={(value) => setNote(value.slice(0, TIME_PERIOD_NOTE_MAX))} multiline /> : null}
      {error ? <p role="alert" className={cn("rounded-lg border p-3 text-sm", indicatorBadge("danger"))}>{error}</p> : null}
      <DialogActions cancel={{ onClick: () => setAsking(null) }}
        primary={primary ? { label: ACTION_LABEL[primary], busy, disabled: busy, testId: `time-period-${primary}`, disabledReason: (primary === "return" || primary === "reopen") && !note.trim() ? "Skriv en kommentar först." : null, onClick: () => void act(primary, asking.person, note) } : null}>
        {secondary ? <Button type="button" variant="outline" disabled={busy} disabledReason={!note.trim() ? "Skriv en kommentar först." : null} onClick={() => void act(secondary, asking.person, note)} data-testid={`time-period-${secondary}`}><Undo2 />{ACTION_LABEL[secondary]}</Button> : null}
      </DialogActions>
    </div> : null}
  </Modal>;

  const monthButtons = <PeriodStepper previousLabel="Föregående månad" nextLabel="Nästa månad" onPrevious={() => move(-1)} onNext={() => move(1)} nextDisabled={atCurrent} />;
  // Påminn is one a day: the button stays, with the reason in visible text beside it.
  const remindButton = (person: Person) => <>
    <Button type="button" size="sm" variant="outline" disabled={busy} disabledReason={person.remindedToday ? "Påmind i dag." : null} aria-describedby={person.remindedToday ? `time-reminded-${person.userId}` : undefined} onClick={() => void act("remind", person)} data-testid="time-period-remind"><BellRing />Påminn</Button>
    <DisabledReason id={`time-reminded-${person.userId}`} reason={person.remindedToday ? "Påmind i dag." : null} />
  </>;
  if (native) return <>
    <ListGroup title="Månadens tid" testId="native-time-period">
      <ListRow twoLines title={capital(data.label)} subtitle={showMine ? ownLine(data.me) : undefined} pill={showMine ? pillOf(data.me.status) : null} value={showMine ? hours(data.me.hours) : undefined} chevron={false} accessory={monthButtons} />
    </ListGroup>
    {showMine ? <>
      {data.me.status === "OPEN" || data.me.status === "RETURNED" ? <NativeActions footer={blocked ?? undefined}>
        <Button type="button" disabled={busy} disabledReason={blocked} onClick={() => void submit()} data-testid="time-period-submit"><Send />Skicka in {data.label}</Button>
      </NativeActions> : null}
    </> : null}
    {showTeam ? <ListGroup title={`Godkänna tid · ${data.label}`} testId="native-time-period-team" alignPills>
      {data.people!.length ? data.people!.map((person) => {
        const actions = choices(person);
        const subtitle = [hours(person.hours), person.absenceDays ? `frånvaro ${days(person.absenceDays)}` : "", person.remindedToday && remindable(person) ? "påmind i dag" : ""].filter(Boolean).join(" · ");
        return <ListRow key={person.userId} title={person.name} subtitle={subtitle} pill={pillOf(person.status)} onClick={actions.length ? () => ask(person, actions) : undefined} testId={`time-period-person-${person.userId}`} />;
      }) : <ListEmpty>Inga medarbetare.</ListEmpty>}
    </ListGroup> : null}
    {errorLine ? <div className="px-4">{errorLine}</div> : null}
    {dialog}
    {confirmElement}
  </>;

  // Teamet som översikt (2026-12-16): the month's key figures first – hours, absence, not sent in, not approved – with the month
  // stepper, then Godkänn tid in the lists' pattern: the status chips with counts, the search, the sort and Rader | Kort, "Visar X av Y".
  if (showTeam) {
    const people = data.people!;
    const open = data.period <= data.current ? people.filter((person) => person.status === "OPEN" || person.status === "RETURNED").length : 0;
    const waiting = people.filter((person) => person.status === "SUBMITTED").length;
    const totalHours = people.reduce((sum, person) => sum + person.hours, 0);
    const totalAbsence = people.reduce((sum, person) => sum + person.absenceDays, 0);
    const tiles = [
      { label: "Rapporterad tid", value: hours(totalHours), detail: `${people.length} medarbetare`, icon: Clock3, tone: "sky", testId: "time-team-kpi-hours" },
      { label: "Frånvaro", value: totalAbsence ? days(totalAbsence) : "0 dagar", detail: "Godkänd frånvaro i månaden", icon: CalendarOff, tone: "violet", testId: "time-team-kpi-absence" },
      { label: "Ej inskickat", value: String(open), detail: open ? "Påminn i listan nedan" : "Alla har skickat in", icon: Send, tone: "amber", testId: "time-team-kpi-open", warn: open > 0 },
      { label: "Ej godkänt", value: String(waiting), detail: waiting ? "Väntar på godkännande" : "Inget väntar", icon: CalendarCheck, tone: "emerald", testId: "time-team-kpi-waiting", warn: waiting > 0 },
    ];
    const chips = (["OPEN", "RETURNED", "SUBMITTED", "APPROVED", "all"] as const).map((value) => ({ value, label: value === "all" ? "Alla" : TIME_PERIOD_LABELS[value], count: value === "all" ? people.length : people.filter((person) => person.status === value).length }));
    const listed = people.filter((person) => (status === "all" || person.status === status) && listSearchMatches(search, [person.name, TIME_PERIOD_LABELS[person.status]]));
    const order: TimePeriodView[] = ["SUBMITTED", "RETURNED", "OPEN", "APPROVED"];
    const sorted = [...listed].sort((a, b) => sort === "hours" ? b.hours - a.hours || a.name.localeCompare(b.name, "sv-SE") : sort === "status" ? order.indexOf(a.status) - order.indexOf(b.status) || a.name.localeCompare(b.name, "sv-SE") : a.name.localeCompare(b.name, "sv-SE"));
    const shown = sorted.slice(0, limit);
    const personActions = (person: Person) => person.canDecide && person.status === "SUBMITTED" ? <>
      <Button type="button" size="sm" disabled={busy} onClick={() => void act("approve", person)} data-testid="time-period-approve"><Check />Godkänn</Button>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => ask(person, ["return"])} data-testid="time-period-return"><Undo2 />Skicka tillbaka</Button>
    </> : person.canDecide && person.status === "APPROVED"
      ? <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => ask(person, ["reopen"])} data-testid="time-period-reopen"><RotateCcw />Öppna igen</Button>
      : remindable(person) ? remindButton(person) : null;
    return <>
      <section aria-labelledby="time-team-kpi-heading" className="space-y-3" data-testid="time-team-kpis" aria-busy={read.fetching || undefined}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 id="time-team-kpi-heading" className="section-title">Nyckeltal · {data.label}</h2><p className="text-xs text-muted-foreground">Teamets tid och frånvaro i månaden, och vad som återstår att skicka in och godkänna.</p></div>
          {monthButtons}
        </div>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {tiles.map((tile) => <div key={tile.label} className={`stat-card stat-${tile.tone}`} data-testid={tile.testId}>
            <span className="stat-icon"><tile.icon className="size-5" /></span>
            <div className="min-w-0 max-w-full">
              <p className="text-xs text-muted-foreground">{tile.label}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{tile.value}</p>
              <p className={cn("truncate text-xs", tile.warn ? cn("font-medium", indicatorText("warning")) : "text-muted-foreground")}>{tile.detail}</p>
            </div>
          </div>)}
        </div>
      </section>
      <ListPanel icon={CalendarCheck} title={`Godkänn tid · ${data.label}`} foldKey="time-period-team" count={people.length}>
        <div className="space-y-3" data-testid="time-period-team" aria-busy={read.fetching || undefined}>
          {errorLine}
          <ListFilterBar testId="time-period-filter" label="Sök och filtrera månadens tid"
            chips={{ label: "Månadens status", chips, value: status, onChange: (value) => { setStatus(value); setLimit(PEOPLE_PAGE); }, testId: "time-period-chips" }}
            search={{ label: "Sök medarbetare", placeholder: "Sök medarbetare", value: search, onChange: (value) => { setSearch(value); setLimit(PEOPLE_PAGE); }, testId: "time-period-search" }}
            sort={{ value: sort, options: [{ value: "name", label: "Namn A–Ö" }, { value: "status", label: "Att göra först" }, { value: "hours", label: "Flest timmar" }], onChange: setSort }}
            view={{ value: view, onChange: setView }} />
          {!people.length ? <p className="text-sm text-muted-foreground">Inga medarbetare.</p>
            : !shown.length ? <p className="text-sm text-muted-foreground">Ingen medarbetare matchar urvalet.</p>
            : view === "cards" ? <ListCardGrid testId="time-period-cards">{shown.map((person) => <ListCard key={person.userId} testId={`time-period-person-${person.userId}`} icon={<AreaIcon area="time" icon={User} />} title={person.name}
              badges={<StatusPill status={person.status} />}
              facts={[{ icon: Clock3, label: "Timmar", value: hours(person.hours) }, { icon: CalendarOff, label: "Frånvaro", value: days(person.absenceDays) }]}
              footer={<span className="flex flex-wrap items-center gap-1.5">{personActions(person)}</span>} />)}</ListCardGrid>
            // The shared table, in its card; from a wide card one row per person, in a narrow one (a phone) each row on three lines.
            : <div className="@container"><table className="data-table block overflow-hidden rounded-lg border @3xl:table" data-testid="time-period-table" data-list-table="">
              <colgroup><col /><col className="w-24" /><col className="w-24" /><col className="w-36" /><col className="w-72" /></colgroup>
              <thead className="hidden @3xl:table-header-group">
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col" className="text-right">Timmar</th>
                  <th scope="col" className="text-right">Frånvaro</th>
                  <th scope="col">Status</th>
                  <th scope="col"><span className="sr-only">Åtgärder</span></th>
                </tr>
              </thead>
              <tbody className="block @3xl:table-row-group">
                {shown.map((person) => <tr key={person.userId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-b px-4 py-2.5 last:border-b-0 @3xl:table-row @3xl:p-0" data-testid={`time-period-person-${person.userId}`}>
                  <td className="min-w-0 truncate font-medium @max-3xl:border-0 @max-3xl:p-0">{person.name}</td>
                  <td className="hidden text-right text-muted-foreground @3xl:table-cell" data-testid="time-period-hours">{hours(person.hours)}</td>
                  <td className="hidden text-right text-muted-foreground @3xl:table-cell" data-testid="time-period-absence">{days(person.absenceDays)}</td>
                  <td className="justify-self-end @max-3xl:border-0 @max-3xl:p-0"><StatusPill status={person.status} /></td>
                  <td className="col-span-2 text-muted-foreground @max-3xl:border-0 @max-3xl:p-0 @3xl:hidden">{hours(person.hours)} · Frånvaro {days(person.absenceDays)}</td>
                  <td className="col-span-2 @max-3xl:border-0 @max-3xl:p-0"><span className="flex flex-wrap items-center gap-1.5 @3xl:justify-end">{personActions(person)}</span></td>
                </tr>)}
              </tbody>
            </table></div>}
          {people.length ? <ShowMore always shown={shown.length} total={listed.length} onMore={() => setLimit((value) => value + PEOPLE_PAGE)} noun="medarbetare" testId="time-period-more" /> : null}
        </div>
        {dialog}
      </ListPanel>
    </>;
  }

  return <Panel icon={CalendarCheck} title="Månadens tid" description="Skicka in månaden när den är klar. Tid som är inskickad går inte att ändra."
    actions={monthButtons}>
    <div className="space-y-4" data-testid="time-period-panel" aria-busy={read.fetching || undefined}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-medium"><span>{capital(data.label)}</span><span className="tabular-nums text-muted-foreground">{hours(data.me.hours)}</span><StatusPill status={data.me.status} /></p>
          <p className="mt-1 text-sm text-muted-foreground" data-testid="time-period-line">{ownLine(data.me)}</p>
        </div>
        {data.me.status === "OPEN" || data.me.status === "RETURNED"
          ? <Button type="button" disabled={busy} disabledReason={blocked} onClick={() => void submit()} data-testid="time-period-submit"><Send />Skicka in</Button> : null}
      </div>
      {errorLine}
    </div>
    {confirmElement}
    {dialog}
  </Panel>;
}
