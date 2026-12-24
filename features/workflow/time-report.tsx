"use client";

import { ReturnButton } from "@/features/kfid/use-return-to";
import { announce, notice } from "@/lib/workflow/toast";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { timeTabHref, type TimeTab } from "@/lib/workflow/time-tabs";
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsUpDown, Clock, FileSpreadsheet, ListChecks, Pencil, Play, Plus, Save, SlidersHorizontal, Trash2, Users, History, CalendarRange, FileDown, UserRoundCheck } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { Input } from "@/components/ui/input";
import { api } from "@/features/kfid/api";
import { DialogActions, Empty, ListPanel, Modal, Panel, ShowMore } from "@/features/kfid/ui";
import { ListFilterBar } from "@/components/list-filter-bar";
import Link from "next/link";
import { ListPreviewProvider } from "@/components/list-preview";
import { ListPreviewPane, PreviewText } from "@/components/list-preview-pane";
import { ListSplit, type ListSplitPane } from "@/components/list-split";
import { StatusPill } from "@/features/integrations/status-pill";
import { calendarDays, calendarTitle, moveCalendar, PersonTotals, sortTimeRows, TIME_LIST_VIEWS, TimeCalendar, timeChipMatches, timeChips, TimeEntryCards, TimeEntryRows, timeSortOptions, useTimeListView, type CalendarMode, type TimeChip, type TimeRowParts, type TimeSort } from "@/features/workflow/time-list-views";
import { DialogPage } from "@/features/kfid/dialog-page";
import { cn } from "@/lib/utils";
import { listSearchMatches } from "@/lib/list-filter";
import { personInitials, personSolidTone } from "@/features/workflow/person-tone";
import { summarizeReportedWeek } from "@/lib/workflow/time-summary";
import { NativeTimerCard } from "@/components/native/timer-card";
import { ADJUST_TIME_ENTRY_KEY, announceTimerChange, stopMessage, useShortStopGuard, useStartTimerGuard } from "@/features/workflow/running-timer";
import { ExportMenu } from "@/features/workflow/export-menu";
import { TimeTypesSection } from "@/features/payroll/time-types-panel";
import { TimePeriodPanel } from "@/features/workflow/time-period-panel";
import { timeCorrectionRequiresReason, TIME_CORRECTION_REASON_MAX, type TimeEntryEvent } from "@/lib/workflow/time-correction";
import { DEFAULT_WORKDAY, effectiveWeeklyWorkMinutes, expectedWorkMinutesSoFar, type Workday } from "@/lib/workflow/work-schedule";
import { NoFixedHoursField, useScheduleDraft, WorkdayFields, type ScheduleParts } from "@/features/workflow/work-schedule-fields";
import { addSwedishDays, formatSwedish, formatSwedishTime, fromSwedishDateInput, fromSwedishDateTimeInput, fromSwedishDateTimeInputKeeping, NONEXISTENT_TIME_ERROR, startOfSwedishMonth, swedishDayKey, swedishMonday, swedishParts, toSwedishDateTimeInput } from "@/lib/swedish-time";
import { useWorkspaceData } from "@/features/kfid/use-workspace-data";
import { DelayedSkeleton, RowsSkeleton } from "@/components/skeleton";
import { ListEmpty, ListGroup, ListRow, ListSkeleton, NativeActions, NativeMenuPage, NativeMonthGrid, NativePage, NativePickerRow, NativeSearch, NativeSegmented, ShowMoreMarker, useNativeTopBar } from "@/components/native";
import { DISCARD_QUESTION, useConfirm } from "@/features/kfid/confirm";
import { leaveWithoutAsking } from "@/lib/workflow/leave-guard";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";
import { useRunningTimers } from "@/components/workspace-actions";
import { previousEntryUrl, returnToWork } from "@/components/history-nav";
import { useNativeMode, useNativeReduced } from "@/features/workflow/use-detail-level";
import { entriesByDay, parseTimeScreen, TIME_SCREEN_TITLE, timeDayGroups, typeOfTaskKind, type TimeScreen } from "@/lib/workflow/native-mode";
import { formatTimerClock, timerElapsedSeconds, type StoppedTimer } from "@/lib/workflow/running-timer";
import { PageHeader } from "@/components/page-shell";
import { IconButton } from "@/components/ui/icon-button";
import { PeriodStepper } from "@/components/ui/period-stepper";
import { listMarksHead, markFirst, markOne, MarkedButton } from "@/components/list-marks";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { useLocalChanges } from "@/features/kfid/use-local-changes";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { saveBlob } from "@/lib/download";
import { groupTimeChoices, searchTimeChoices } from "@/lib/workflow/time-choices";
import { invalidateWorkspaceCache } from "@/lib/workflow/workspace-cache";
import { otherDayInputs, rangeAtSave, rangeForLength, resolveTimeType, selectableTimeTypes, type RangeAnchor, type TimeTypeView } from "@/lib/workflow/time-types";

/** `timeTypeId` (Tidstyper, 2026-10-29): the company's type; null/missing = the standard type. Local has no types. */
export type TimeEntry = { id: string; userId: string; startedAt: string; endedAt: string | null; durationSec: number; note: string; createdAt: string; updatedAt: string; corrected?: boolean; timeTypeId?: string | null };
/**
 * What time is reported on (Arbetsordern styr, 2026-10-26): a work order, or a project itself (kind PROJECT, id = the
 * project's) for project time without a work order. RISK_ASSESSMENT and FORM only appear in an older Local file.
 */
export type TimeTask = { id: string; title: string; kind: "WORK_ORDER" | "RISK_ASSESSMENT" | "FORM" | "PROJECT"; status: string; projectId: string | null; updatedAt?: string; project?: { name: string } | null; archived?: boolean; timeEntries: TimeEntry[];
  /** The person is responsible for the work order or booked on it (Cloud; användartest 2026-10-31, F4): listed first in Välj jobb. */
  mine?: boolean;
  /** Tid på jobbet (Fas 2): the work order the task belongs to; time written on the task is recorded there. */
  workOrder?: { id: string; title: string } | null };
/** `taskId` is the chosen source's id; the save sends `projectId` instead when it is a project (one owner per entry). */
export type TimeEntryInput = { id?: string; taskId: string; userId?: string; startedAt: string; endedAt: string; note: string; timeTypeId?: string | null };
export type TimeSchedule = { organizationWeeklyWorkMinutes: number; memberWeeklyWorkMinutes: number | null; canEditOrganization: boolean; events: { id: string; scope: string; previousMinutes: number | null; nextMinutes: number | null; actorName: string; createdAt: string }[];
  /** Arbetstid (2026-10-30): the company's workday (minutes after midnight; left out = 07:00–16:00) and the person's Ingen fast arbetstid. */
  workdayStartMinutes?: number; workdayEndMinutes?: number; noFixedHours?: boolean };
/** Ingen fast arbetstid goes with the person's own hours (Cloud and the demo; Local has one person and leaves it out). */
type ScheduleInput = { scope: "ORGANIZATION" | "MEMBER"; minutes: number | null; noFixedHours?: boolean };
/** canEdit: the person may correct others' time (admins); Teamet alone only reads (2026-10-28). */
type TimeTeam = { canEdit?: boolean; members: { id: string; name: string }[]; entries: (TimeEntry & { taskId: string })[]; from?: string; to?: string };

type LocalTimeAdapter = { tasks: TimeTask[]; schedule?: TimeSchedule; save: (entry: TimeEntryInput, reason: string) => Promise<void>; remove: (id: string, reason: string) => Promise<void>; history: (entryId: string) => TimeEntryEvent[]; saveSchedule: (input: ScheduleInput) => Promise<void> };
type ReportRow = TimeEntry & { taskId: string; taskTitle: string; projectName: string; /** The type's name, "" without a list (Local). */ typeName: string };

// All days, weeks, form values and labels are Swedish time (Europe/Stockholm), independent of the browser.
const localInput = (value: Date) => toSwedishDateTimeInput(value);
const dateKey = (value: Date | string) => swedishDayKey(value);
const minutes = (seconds: number) => `${Math.floor(seconds / 3600)} h ${Math.round((seconds % 3600) / 60)} min`;
// Under an hour in minutes (a 2-minute entry is "2 min", never "0 h"); from an hour in hours with one decimal.
const hoursLabel = (seconds: number) => !seconds ? "–" : seconds < 3600 ? `${Math.max(1, Math.round(seconds / 60))} min` : `${(seconds / 3600).toLocaleString("sv-SE", { maximumFractionDigits: 1 })} h`;
const monday = (value: Date) => swedishMonday(value);
/** Min vecka's chip (2026-11-22): the goal reached, or what is missing of the workdays so far (expectedWorkMinutesSoFar). */
const weekGoalText = (reached: boolean, missingMinutes: number | null) => reached ? "Veckomålet nått" : (missingMinutes ?? 0) > 0 ? `Saknar ${hoursLabel((missingMinutes ?? 0) * 60)}` : "Inget saknas hittills";
const addDays = (value: Date, amount: number) => addSwedishDays(value, amount);
const dayOfMonth = (value: Date) => swedishParts(value).day;
const weekdayShort = (value: Date) => formatSwedish(value, { weekday: "short" });
const longDay = (value: Date) => formatSwedish(value, { weekday: "long", day: "numeric", month: "long" });
const dateTime = (value: string | Date) => formatSwedish(value, { dateStyle: "short", timeStyle: "short" });
/** "Måndag 5 oktober": only the first letter is raised (CSS capitalize raises every word). */
const firstUpper = (text: string) => text.charAt(0).toLocaleUpperCase("sv-SE") + text.slice(1);
/** Time entries are shown 25 at a time with Visa fler (bounded lists, one page scroll). */
const TIME_PAGE = 25;
/** Rapporterad tid on Min tid (2026-11-02): five rows at a time, with its filters and Visa fler tidposter; the phone's own screen keeps TIME_PAGE. */
const REPORTED_PAGE = 5;
type TimeAnswer = { currentUserId: string; ownFrom?: string; tasks: TimeTask[]; team: TimeTeam | null; schedule: TimeSchedule; /** The work order (or project) a focused task's time is on. */ focusTaskId?: string | null;
  /** Tidstyper (2026-10-29): the company's list, inactive ones too (old entries keep their name). */ timeTypes?: TimeTypeView[] };
const NO_TASKS: TimeTask[] = [];
const NO_TYPES: TimeTypeView[] = [];
/** The name of an entry's type ("" without a list, as in Local). */
const typeNameOf = (types: readonly TimeTypeView[], entry: Pick<TimeEntry, "timeTypeId">) => types.length ? resolveTimeType(types, entry.timeTypeId)?.name ?? "" : "";
const entryCount = (count: number) => `${count} ${count === 1 ? "tidpost" : "tidposter"}`;
const projectName = (task: TimeTask) => task.kind === "PROJECT" ? `Projekttid: ${task.title}` : task.project?.name ?? "Utan projekt";
/** The source as the pickers name it: a work order by its title, a project as "Projekttid: X". */
export const timeSourceLabel = (task: Pick<TimeTask, "kind" | "title">) => task.kind === "PROJECT" ? `Projekttid: ${task.title}` : task.title;
const taskState = (task: TimeTask | undefined) => task ? { status: task.status, archived: Boolean(task.archived) } : undefined;
function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(";")).join("\r\n");
  saveBlob(["﻿", csv], filename, "text/csv;charset=utf-8");
}
const csvRow = (entry: ReportRow, types: readonly TimeTypeView[], person?: string) => { return [...(person === undefined ? [] : [person]), dateKey(entry.startedAt), formatSwedishTime(entry.startedAt), entry.endedAt ? formatSwedishTime(entry.endedAt) : "Pågår", String(Math.round(entry.durationSec / 60)), (Math.round(entry.durationSec / 36) / 100).toFixed(2).replace(".", ","), ...(types.length ? [typeNameOf(types, entry)] : []), entry.projectName, entry.taskTitle, entry.note]; };
const csvHeader = (types: readonly TimeTypeView[], person: boolean) => [...(person ? ["Medarbetare"] : []), "Datum", "Start", "Slut", "Tid (min)", "Timmar", ...(types.length ? ["Tidstyp"] : []), "Projekt", "Uppgift", "Anteckning"];

type TimeMarks = ReturnType<typeof useListMarks<ReportRow>>;
/** An entry as its box and the questions name it: the job and when. */
const entryName = (entry: ReportRow) => `${entry.taskTitle}, ${dateTime(entry.startedAt)}`;
/** The head over a time list: Redigera for one, Ta bort for one or several. */
const timeMarksHead = ({ list, testId, cards, busy, onEdit, onDelete }: { list: TimeMarks; testId: string; cards: boolean; busy: boolean; onEdit: (entry: ReportRow) => void; onDelete: (list: TimeMarks) => void }) => listMarksHead({ marks: list.marks, testId, cards, actions: <>
  <MarkedButton icon={Pencil} reason={markOne(list.marked.length, "en tidpost")} busy={busy} onClick={() => onEdit(list.marked[0]!)} testId={`${testId}-edit-marked`}>Redigera</MarkedButton>
  <MarkedButton danger reason={list.marked.length ? null : markFirst("tidposter")} busy={busy} onClick={() => onDelete(list)} testId={`${testId}-remove-marked`}>Ta bort</MarkedButton>
</> });

function MemberInitials({ id, name }: { id: string; name: string }) {
  return <span aria-hidden="true" title={name} className={cn("flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white", personSolidTone(id))}>{personInitials(name)}</span>;
}

/** `tab` (beslut 13, 2026-11-01): Min tid, or Teamet with the month's table and the team's time; Lön och export is features/payroll/time-payroll-tab.tsx. */
export function TimeReport({ local, focusTaskId, tab = "mine" }: { local?: LocalTimeAdapter; focusTaskId?: string; tab?: Exclude<TimeTab, "payroll"> }) {
  // Cloud sends the team's entries for a date range only; the team filter's Från/Till choose the range.
  const [teamRange, setTeamRange] = useState({ from: "", to: "" });
  const [mode, setMode] = useState<CalendarMode>("week");
  const [anchor, setAnchor] = useState(() => new Date());
  const [open, setOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [editing, setEditing] = useState<ReportRow | null>(null);
  /** What Ta bort asks about: the marked entries of a list, or the one shown in Teamet's pane (no `list`). */
  const [deleting, setDeleting] = useState<{ entries: ReportRow[]; list?: TimeMarks } | null>(null);
  const [confirm, confirmElement] = useConfirm();
  const changeLocal = useLocalChanges(local);
  const [busy, setBusy] = useState(false);
  const [actionError, setError] = useState("");
  const [reportScope, setReportScope] = useState<"all" | "visible">("all");
  const [reportProject, setReportProject] = useState("");
  const [reportTask, setReportTask] = useState("");
  const [reportSearch, setReportSearch] = useState("");
  const [reportLimit, setReportLimit] = useState(REPORTED_PAGE);
  // Rapporterad tid in the lists' pattern (2026-12-16): the period chips, the sort and Rader, Kort or Kalender (the computer's page).
  const [ownChip, setOwnChip] = useState<TimeChip>("all");
  const [ownSort, setOwnSort] = useState<TimeSort>("newest");
  const [ownView, setOwnView] = useTimeListView("own");
  const [nativeReportLimit, setNativeReportLimit] = useState(TIME_PAGE);
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const [newEntryKey, setNewEntryKey] = useState(0);
  const appliedFocusTaskId = useRef<string | null>(null);
  // Nivå 1 på mobil (2026-10-09): Tid as a list – today and the timer, the week per day, Lägg till tid and Mer –
  // whose rows open the page's own form and panels as screens (`&step=`). The same calls and rules as the page.
  const native = useNativeMode();
  // Teamets tid, Arbetstid and Exportera are office work: on a phone rows of Tid with Visa mer (A2).
  const reduced = useNativeReduced();
  const searchParams = useSearchParams();
  const router = useRouter();
  // On a phone Teamet is the screen of its own it always was; its address is the tab's.
  const screen = native ? parseTimeScreen(searchParams.get("step")) ?? (tab === "team" ? "team" : null) : null;
  const entryParam = native ? searchParams.get("entry") : null;
  const screenUrl = (next: TimeScreen | null, entry?: string, date?: string) => {
    const params = new URLSearchParams(searchParams.toString()); params.set("view", "time"); params.delete("tab");
    if (next) params.set("step", next); else params.delete("step");
    if (entry) params.set("entry", entry); else params.delete("entry");
    // An empty day of the calendar opens Rapportera tid on that day (2026-10-12).
    if (date) params.set("date", date); else params.delete("date");
    return `/?${params.toString()}`;
  };
  const closeScreen = () => returnToWork(screenUrl(null), (href) => router.push(href));
  // Back from a screen opened inside Tid (an entry from Rapporterad tid, the calendar or Teamets tid): the browser's own
  // step back when the person came from Tid, so the list keeps its search and scroll; otherwise the list itself.
  const backInTime = (fallback: TimeScreen | null) => { if (previousEntryUrl()?.includes("view=time")) window.history.back(); else router.push(screenUrl(fallback)); };
  // The entry and Lägg till tid screens set their own bar (Avbryt/Spara) from the form.
  // Lägg till tid, a time entry and Arbetstid are forms with Avbryt/Spara of their own in the bar.
  // The calendar opens on the month (a real calendar, 2026-10-12); set once when the screen is first shown.
  const [calendarShown, setCalendarShown] = useState(false);
  if (screen === "calendar" && !calendarShown) { setCalendarShown(true); setMode("month"); }
  useNativeTopBar(screen && screen !== "add" && screen !== "entry" && screen !== "schedule" ? { title: TIME_SCREEN_TITLE[screen], back: { label: "Tid" } } : null);
  // Cloud sends the person's own time from a date (quality check 2026-10-05, F6: everything was 5.3 MB); going further
  // back in the calendar or "Visa äldre tid" moves the date. Local has the whole file.
  const [ownFrom, setOwnFrom] = useState("");
  // Steg 7 (stabil sidladdning): the person's time through the workspace's memory cache – Tid opened again shows the week and
  // the entries at once and reads them again; a new period or team range keeps what is shown until its answer comes.
  const timeKey = local ? null : `/api/workflow-time?${new URLSearchParams({ teamFrom: teamRange.from, teamTo: teamRange.to, ownFrom, ...(focusTaskId ? { taskId: focusTaskId } : {}) })}`;
  const read = useWorkspaceData<TimeAnswer>(timeKey, (signal) => api<TimeAnswer>(timeKey!, { signal }), { keepPrevious: true });
  const load = read.reload;
  const cloudTasks = read.data?.tasks ?? NO_TASKS;
  const cloudSchedule = read.data?.schedule ?? null;
  const team = read.data?.team ?? null;
  const currentUserId = read.data?.currentUserId ?? "";
  const loadedFrom = read.data?.ownFrom ?? "";
  const loaded = Boolean(local) || read.data !== undefined;
  const error = actionError || read.error;
  const tasks = local?.tasks ?? cloudTasks;
  const timeTypes = local ? NO_TYPES : read.data?.timeTypes ?? NO_TYPES;
  const schedule = local?.schedule ?? cloudSchedule;
  // The Local file owner is the local administrator; in Cloud admins and team:read receive the team payload, and only
  // admins may correct it (2026-10-28).
  const isAdmin = Boolean(local) || team?.canEdit === true;
  const taskById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  // A task given in the address is its work order's time (the server says which); a project is its own.
  const focusedTask = (focusTaskId ? taskById.get(focusTaskId) : undefined) ?? (read.data?.focusTaskId ? taskById.get(read.data.focusTaskId) : undefined);
  useEffect(() => {
    if (!focusedTask || appliedFocusTaskId.current === focusedTask.id) return;
    setReportScope("all");
    setOwnChip("all");
    setReportProject("");
    setReportTask(focusedTask.id);
    appliedFocusTaskId.current = focusedTask.id;
  }, [focusedTask]);
  const entries = useMemo<ReportRow[]>(() => tasks.flatMap((task) => task.timeEntries.map((entry) => ({ ...entry, taskId: task.id, taskTitle: task.title, projectName: projectName(task), typeName: typeNameOf(timeTypes, entry) }))).sort((a, b) => b.startedAt.localeCompare(a.startedAt)), [tasks, timeTypes]);
  // Teamets poster with their job (Förhandsvisning beside Teamet, PROV 2026-12-20): the rows the pane shows.
  const teamEntries = useMemo(() => (team?.entries ?? []).flatMap((entry): ReportRow[] => { const owner = taskById.get(entry.taskId); return owner ? [{ ...entry, taskTitle: owner.title, projectName: projectName(owner), typeName: typeNameOf(timeTypes, entry) }] : []; }), [taskById, team, timeTypes]);
  // "Justera tiden" after a long timer (2026-09-26) opens that entry for editing once it has loaded.
  // Read one microtask after the effect, so the editor is not opened inside the effect body.
  useEffect(() => {
    queueMicrotask(() => {
      let entryId: string | null = null;
      try { entryId = window.sessionStorage.getItem(ADJUST_TIME_ENTRY_KEY); } catch { return; }
      const entry = entryId ? entries.find((item) => item.id === entryId) : undefined;
      if (!entry) return;
      try { window.sessionStorage.removeItem(ADJUST_TIME_ENTRY_KEY); } catch { /* ignore */ }
      setError("");
      // Level 1 on a phone: the entry's own screen instead of a dialog.
      if (native) router.push(`/?view=time&step=entry&entry=${encodeURIComponent(entry.id)}`);
      else { setEditing(entry); setOpen(true); }
    });
  }, [entries, native, router]);
  const reportProjects = useMemo(() => [...new Set(tasks.map(projectName))].sort(), [tasks]);
  const reportTasks = useMemo(() => tasks.filter((task) => !reportProject || projectName(task) === reportProject), [reportProject, tasks]);
  const days = useMemo(() => calendarDays(anchor, mode), [anchor, mode]);
  // A calendar period before the loaded time asks the server for the earlier entries too; checked while rendering when
  // the period or the loaded time changes (React's "adjust state when a value changes").
  const [periodSeen, setPeriodSeen] = useState({ days, loadedFrom, local });
  if (periodSeen.days !== days || periodSeen.loadedFrom !== loadedFrom || periodSeen.local !== local) {
    setPeriodSeen({ days, loadedFrom, local });
    const first = local || !loadedFrom ? "" : dateKey(addDays(days[0], -7));
    if (first && first < loadedFrom) setOwnFrom((current) => current && current <= first ? current : first);
  }
  const showOlder = () => { if (loadedFrom) setOwnFrom(dateKey(addDays(fromSwedishDateInput(loadedFrom)!, -365))); };
  const visibleEntries = useMemo(() => { const keys = new Set(days.map(dateKey)); return entries.filter((entry) => keys.has(dateKey(new Date(entry.startedAt)))); }, [days, entries]);
  const selectedDayKey = selectedDay ? dateKey(selectedDay) : null;
  const reportEntries = useMemo(() => entries.filter((entry) => {
    if (selectedDayKey && dateKey(new Date(entry.startedAt)) !== selectedDayKey) return false;
    if (reportScope === "visible" && !visibleEntries.some((visible) => visible.id === entry.id)) return false;
    if (reportProject && entry.projectName !== reportProject) return false;
    if (reportTask && entry.taskId !== reportTask) return false;
    const needle = reportSearch.trim().toLocaleLowerCase("sv-SE");
    return !needle || [entry.taskTitle, entry.projectName, entry.note, entry.typeName].some((value) => value.toLocaleLowerCase("sv-SE").includes(needle));
  }), [entries, reportProject, reportScope, reportSearch, reportTask, selectedDayKey, visibleEntries]);
  const reportSeconds = reportEntries.reduce((sum, entry) => sum + entry.durationSec, 0);
  // The computer's list: the chosen chip and sort over the same filtered entries (the phone keeps its day groups).
  const calendarKeys = useMemo(() => new Set(days.map(dateKey)), [days]);
  const ownChips = useMemo(() => timeChips(reportEntries, ["today", "week", "month", "calendar", "all"], calendarKeys), [calendarKeys, reportEntries]);
  const ownRows = useMemo(() => sortTimeRows(reportEntries.filter((entry) => timeChipMatches(ownChip, entry, calendarKeys)), ownSort), [calendarKeys, ownChip, ownSort, reportEntries]);
  const ownSeconds = ownRows.reduce((sum, entry) => sum + entry.durationSec, 0);
  const total = visibleEntries.reduce((sum, entry) => sum + entry.durationSec, 0);
  const reportedWeek = useMemo(() => summarizeReportedWeek(entries, anchor), [anchor, entries]);
  const reportedWeekMinutes = Math.round(reportedWeek.totalSeconds / 60);
  const weekLabel = dateKey(monday(anchor)) === dateKey(monday(new Date())) ? "denna vecka" : `vecka ${formatSwedish(reportedWeek.days[0].date, { day: "numeric", month: "short" })}–${formatSwedish(reportedWeek.days[6].date, { day: "numeric", month: "short" })}`;
  // Ingen fast arbetstid (2026-10-30): no weekly target at all, only the reported hours.
  const noFixedHours = Boolean(schedule?.noFixedHours);
  const weeklyTarget = schedule && !noFixedHours ? effectiveWeeklyWorkMinutes(schedule.organizationWeeklyWorkMinutes, schedule.memberWeeklyWorkMinutes) : null;
  // What is missing so far (2026-11-22): only the workdays Monday–Friday up to and including today count, not the whole
  // week – on a Monday one day, at the weekend Monday–Friday, an earlier week all five, a later one none.
  const weekFrom = dateKey(monday(anchor));
  const weeklyExpectedSoFar = weeklyTarget !== null ? expectedWorkMinutesSoFar({ from: weekFrom, to: dateKey(addDays(monday(anchor), 6)), today: dateKey(new Date()), weeklyMinutes: weeklyTarget }) : null;
  const weeklyRemaining = weeklyExpectedSoFar !== null ? Math.max(0, weeklyExpectedSoFar - reportedWeekMinutes) : null;
  const weeklyGoalReached = weeklyTarget !== null && reportedWeekMinutes >= weeklyTarget;
  const weeklyPercent = weeklyTarget ? Math.min(100, Math.round((reportedWeekMinutes / weeklyTarget) * 100)) : 0;
  const dailyTargetSeconds = weeklyTarget ? (weeklyTarget * 60) / 5 : 0;
  const ownsEntry = (entry: TimeEntry) => Boolean(local) || entry.userId === currentUserId;
  // Mirrors the server rule so blocked actions are explained instead of failing after a click.
  const lockedReason = (entry: ReportRow) => {
    const task = taskById.get(entry.taskId);
    if (task?.archived) return "Projektet är arkiverat. Återställ det för att ändra tiden.";
    if (task?.status === "COMPLETED" && !isAdmin) return "Uppgiften är färdigställd. Be en administratör korrigera tiden.";
    if (task?.status === "CANCELLED" && !isAdmin) return "Det här har utgått. Be en administratör korrigera tiden.";
    return "";
  };

  async function save(input: TimeEntryInput, reason: string) {
    setBusy(true); setError("");
    try {
      let warning = "";
      // Projekttid: a project source is sent as projectId, so the entry has the project as its one owner.
      const source = taskById.get(input.taskId);
      const entry = source?.kind === "PROJECT" ? { ...input, taskId: undefined, projectId: input.taskId } : input;
      if (local) await local.save(input, reason);
      else warning = (await api<{ warning?: string }>("/api/workflow-time", { method: "POST", body: JSON.stringify({ action: "save", entry, reason }) })).warning ?? "";
      // One message per event (2026-10-18): the overlap warning, else a short confirmation – the form empties after a save.
      announce(warning || "Tid sparad");
      await load(); invalidateWorkspaceCache("/api/time-periods"); setOpen(false); setEditing(null);
      if (!input.id) setNewEntryKey((value) => value + 1);
      return true;
    } catch (issue) { setError((issue as Error).message); return false; }
    finally { setBusy(false); }
  }
  const removeEntry = (id: string, reason: string) => local ? changeLocal((file) => file.remove(id, reason)) : api("/api/workflow-time", { method: "POST", body: JSON.stringify({ action: "delete", id, reason }) });
  async function remove(id: string, reason: string) {
    setBusy(true); setError("");
    try { await removeEntry(id, reason); await load(); invalidateWorkspaceCache("/api/time-periods"); setDeleting(null); return true; }
    catch (issue) { setError((issue as Error).message); return false; }
    finally { setBusy(false); }
  }
  /** Ta bort for the marked entries: one comment for all of them, and the server decides each on its own. Nothing removed: the dialog and the comment stay. */
  async function removeMarked(list: TimeMarks, reason: string) {
    setBusy(true); setError("");
    await list.run({ confirm, noun: ["tidpost", "tidposter"], work: (ids) => removeEach(ids, (id) => removeEntry(id, reason)),
      after: async (removed) => { if (removed.length) { await load(); invalidateWorkspaceCache("/api/time-periods"); setDeleting(null); } setBusy(false); } });
    setBusy(false);
  }
  // Arbetstid (Spara-regeln, 2026-12-02): ONE Spara for the whole form – the person's own hours, and for an admin the
  // organisation's standard and the company's workday when they were changed – one besked, and the form closes.
  async function saveSchedule(parts: ScheduleParts) {
    setBusy(true); setError("");
    const send = async (input: ScheduleInput) => {
      if (local) await local.saveSchedule(input);
      else await api("/api/workflow-time", { method: "POST", body: JSON.stringify({ action: "schedule_save", ...input }) });
    };
    try {
      if (parts.organization) await send(parts.organization);
      // Företagets arbetsdag (admins; Cloud and the demo).
      if (parts.workday && !local) await api("/api/workflow-time", { method: "POST", body: JSON.stringify({ action: "workday_save", ...parts.workday }) });
      await send(parts.member);
      await load(); setScheduleOpen(false);
      notice("Arbetstiden är sparad.");
      return true;
    } catch (issue) { setError((issue as Error).message); return false; }
    finally { setBusy(false); }
  }
  const workday: Workday | undefined = local ? undefined : { startMinutes: schedule?.workdayStartMinutes ?? DEFAULT_WORKDAY.startMinutes, endMinutes: schedule?.workdayEndMinutes ?? DEFAULT_WORKDAY.endMinutes };
  const loadHistory = useCallback(async (entryId: string) => local ? local.history(entryId) : (await api<{ events: TimeEntryEvent[] }>(`/api/workflow-time?history=${encodeURIComponent(entryId)}`)).events, [local]);
  function move(amount: number) { setAnchor((current) => moveCalendar(current, mode, amount)); }
  function toggleDay(day: Date) { setSelectedDay((current) => current && dateKey(current) === dateKey(day) ? null : day); }
  // Level 1 on a phone (2026-10-09): an entry is changed and removed on its own screen, never in a dialog.
  const openEditor = (entry: ReportRow) => { setError(""); if (native) router.push(screenUrl("entry", entry.id)); else { setEditing(entry); setOpen(true); } };
  const openDelete = (entry: ReportRow) => { setError(""); if (native) router.push(screenUrl("entry", entry.id)); else setDeleting({ entries: [entry] }); };
  const openDeleteMarked = (list: TimeMarks) => { setError(""); setDeleting({ entries: list.marked, list }); };
  const title = calendarTitle(anchor, mode, days);
  // Markera flera (2026-12-21: never a button on each row): Redigera and Ta bort once, in the list's head. A locked entry has no box.
  const ownShown = ownRows.slice(0, reportLimit);
  const ownList = useListMarks({ items: ownShown, idOf: (entry) => entry.id, nameOf: entryName, can: (entry) => !lockedReason(entry) });
  const editingOwner = editing ? team?.members.find((member) => member.id === editing.userId)?.name : undefined;
  // PL13: the button is always live (it looked switched off in a week without time); the window says why there is no file.
  const exportMenu = <ExportMenu title="Exportera tidrapport" description={`Dina ${visibleEntries.length} visade poster ${dateKey(days[0])} – ${dateKey(days.at(-1)!)}. Filen öppnas i Excel.`}
      formats={[{ id: "csv", label: "CSV", icon: FileSpreadsheet, primary: true, disabled: !visibleEntries.length, hint: visibleEntries.length ? undefined : "Ingen tid i perioden.", run: () => downloadCsv(`tidrapport-${dateKey(days[0])}-${dateKey(days.at(-1)!)}.csv`, [csvHeader(timeTypes, false), ...visibleEntries.map((entry) => csvRow(entry, timeTypes))]) }]} />;
  const ownParts: TimeRowParts<ReportRow> = {
    badge: (entry) => entry.corrected ? "Korrigerad av administratör" : null,
    reason: (entry) => lockedReason(entry) ? <DisabledReason id={`time-locked-${entry.id}`} reason={lockedReason(entry)} className="mt-1" /> : null,
    marks: ownList.marks, name: entryName,
    head: (cards) => timeMarksHead({ list: ownList, testId: "own-time", cards, busy, onEdit: openEditor, onDelete: openDeleteMarked }),
    onOpen: (entry) => lockedReason(entry) ? undefined : () => openEditor(entry),
  };
  const older = !local && loadedFrom && reportScope === "all" && ownChip !== "today" && ownChip !== "week" ? <div className="mt-3 flex flex-wrap items-center gap-3 border-t pt-3"><p className="text-xs text-muted-foreground">Visar tid från {loadedFrom}.</p><Button variant="outline" size="sm" onClick={showOlder}>Visa äldre tid</Button></div> : null;
  // Rapporterad tid in the lists' pattern (2026-12-16, Arbetsordrar the model): the period chips with counts, the search, Projekt
  // and Arbetsorder, the sort and Rader | Kort | Kalender at the right; the list in the card with "Visar X av Y". Kalender is the
  // calendar that was Kalenderöversikt's card of its own, now a view of the same entries.
  const reportedPanel = (
    // Before the first answer: the panel with grey rows where the entries will be (steg 6), not "Ingen rapporterad tid".
    !loaded ? <Panel icon={History} title="Rapporterad tid" description="Filtrera, redigera eller flytta rapporterad tid mellan arbetsordrar och projekt.">
      <DelayedSkeleton testId="time-loading"><RowsSkeleton rows={5} label="Hämtar tid…" /></DelayedSkeleton>
    </Panel>
    : entries.length || focusedTask ? <ListPanel foldKey="time-reported" className="@container" icon={History} title="Rapporterad tid" count={reportEntries.length} description="Filtrera, redigera eller flytta rapporterad tid mellan arbetsordrar och projekt.">
      <ListFilterBar testId="own-time-filter" label="Sök och filtrera rapporterad tid"
        chips={{ label: "Visa tid", chips: ownChips, value: ownChip, onChange: (value) => { setOwnChip(value); setReportLimit(REPORTED_PAGE); }, testId: "own-time-chips" }}
        search={{ label: "Sök i rapporterad tid", placeholder: "Sök arbetsorder, projekt eller anteckning", value: reportSearch, onChange: (value) => { setReportSearch(value); setReportLimit(REPORTED_PAGE); } }}
        extras={[
          { key: "project", label: "Projekt", value: reportProject, onChange: (value) => { setReportProject(value); setReportTask(""); }, options: [{ value: "", label: "Alla projekt" }, ...reportProjects.map((project) => ({ value: project, label: project }))] },
          { key: "task", label: "Arbetsorder", testId: "own-time-task", value: reportTask, onChange: setReportTask, options: [{ value: "", label: "Alla arbetsordrar och projekt" }, ...reportTasks.map((task) => ({ value: task.id, label: timeSourceLabel(task) }))] },
        ]}
        sort={{ value: ownSort, options: timeSortOptions(["newest", "oldest", "longest"]), onChange: setOwnSort }}
        view={{ value: ownView, onChange: setOwnView, views: TIME_LIST_VIEWS }} />
      <p className="mt-3 text-xs text-muted-foreground" role="status">Dina: {entryCount(ownRows.length)} · totalt <span className="font-medium text-foreground">{minutes(ownSeconds)}</span></p>
      {ownView === "calendar" ? <TimeCalendar testId="time-calendar" rows={ownRows} mode={mode} onMode={setMode} anchor={anchor} onAnchor={setAnchor} onOpen={openEditor} locked={lockedReason} />
        : !ownRows.length ? <p className="mt-2 border-t pt-4 text-sm text-muted-foreground">Inga tidposter matchar dina filter.</p>
        : ownView === "cards" ? <div className="mt-2"><TimeEntryCards testId="own-time-entry" rows={ownShown} parts={ownParts} /></div>
        : <div className="mt-2"><TimeEntryRows label="Rapporterad tid" testId="own-time-entry" rows={ownShown} parts={ownParts} /></div>}
      {ownView !== "calendar" && ownRows.length ? <ShowMore always shown={Math.min(reportLimit, ownRows.length)} total={ownRows.length} onMore={() => setReportLimit((value) => value + REPORTED_PAGE)} label="Visa fler tidposter" noun="tidposter" testId="own-time-more" /> : null}
      {ownView === "calendar" || ownRows.length <= reportLimit ? older : null}
    </ListPanel> : <Empty title="Ingen rapporterad tid" description="Starta tiden på en arbetsorder eller ett projekt, eller registrera tiden här.">
      {!local && loadedFrom ? <Button variant="outline" size="sm" onClick={showOlder}>Visa äldre tid än {loadedFrom}</Button> : null}
    </Empty>
  );
  const teamPanel = team ? <TeamTime previewHref={local ? undefined : teamEntryHref} team={team} tasks={tasks} timeTypes={timeTypes} taskById={taskById} busy={busy} onEdit={openEditor} onDelete={openDeleteMarked} lockedReason={lockedReason} onRange={(from, to) => setTeamRange((current) => current.from === from && current.to === to ? current : { from, to })} /> : null;
  const dialogs = <>
    {confirmElement}
    <DialogPage pageKey="redigera-tid" size="form" panelTitle="Tidposten" open={open} onOpenChange={(value) => { setOpen(value); if (!value) setEditing(null); }} title="Redigera tid">
      {editing ? <TimeEntryForm key={editing.id} onCancel={() => { setOpen(false); setEditing(null); }} tasks={tasks} timeTypes={timeTypes} entry={editing} ownerName={!ownsEntry(editing) ? editingOwner ?? "annan medarbetare" : undefined} currentUserId={currentUserId} isAdmin={isAdmin} ownsEntry={(userId) => Boolean(local) || userId === currentUserId} busy={busy} error={error} onSave={save} loadHistory={loadHistory} /> : null}
    </DialogPage>
    <Modal open={Boolean(deleting)} onOpenChange={(value) => { if (!value) setDeleting(null); }} title={deleting && deleting.entries.length > 1 ? `Ta bort ${deleting.entries.length} tidposter` : "Ta bort tidpost"} size="compact">
      {deleting ? <DeleteTimeEntry entries={deleting.entries} reasonRequired={deleting.entries.some((entry) => timeCorrectionRequiresReason({ actorIsAdmin: isAdmin, actorOwnsEntry: ownsEntry(entry), source: taskState(taskById.get(entry.taskId)) }))} busy={busy} error={error} onCancel={() => setDeleting(null)}
        onConfirm={(reason) => void (deleting.list ? removeMarked(deleting.list, reason) : remove(deleting.entries[0]!.id, reason))} /> : null}
    </Modal>
    {/* Larger than the popup ceiling (Popupstorlek, 2026-10-13): a page on displays 2 and 3 (level 1 has its own Arbetstid screen). */}
    <DialogPage pageKey="arbetstid" size="page" panelTitle="Arbetstid" open={scheduleOpen} onOpenChange={setScheduleOpen} title="Ordinarie veckoarbetstid">{schedule && <WorkScheduleForm schedule={schedule} busy={busy} error={error} onCancel={() => setScheduleOpen(false)} onSave={async (parts) => { await saveSchedule(parts); }} workday={workday} />}</DialogPage>
  </>;
  // Lägg till tid opened from the calendar (`date` in the address) leads back to the calendar on that day after Spara
  // (2026-10-12), not to the Tid start page; Avbryt goes back the same way.
  const [calendarDay, setCalendarDay] = useState<string | null>(null);
  const returnToCalendar = (day: string) => { const date = fromSwedishDateInput(day); if (date) setAnchor(date); setCalendarDay(day); backInTime("calendar"); };
  const addFromDay = native ? searchParams.get("date") : null;
  const closeAdd = () => { if (addFromDay) returnToCalendar(addFromDay); else closeScreen(); };
  const newEntryForm = (nativeBar?: { title: string; onCancel: () => void }) => <TimeEntryForm key={`new-${newEntryKey}-${currentUserId}-${focusedTask?.id ?? ""}-${timeTypes.length}-${workday?.startMinutes ?? ""}`} tasks={tasks} timeTypes={timeTypes} entry={null} preferredTaskId={focusedTask?.id} initialDay={addFromDay ?? undefined} workdayStartMinutes={workday?.startMinutes} members={team?.canEdit ? team.members : undefined} currentUserId={currentUserId} isAdmin={isAdmin} ownsEntry={(userId) => Boolean(local) || userId === currentUserId} busy={busy} error={!open && !deleting && !scheduleOpen ? error : ""} onSave={nativeBar ? async (input, reason) => { if (await save(input, reason)) closeAdd(); } : save} nativeBar={nativeBar} />;
  if (native) {
    // Nivå 1 på mobil (2026-10-09): every part of Tid is a screen of its own – lists of rows, an entry on its own
    // screen with Avbryt/Spara in the top bar and Ta bort inside it; no dialogs, tables or scroll boxes inside the page.
    // native-form-screen: the fields in one white group, as on the app's other form screens (mobil 2026-11-18, app/globals.css).
    if (screen === "add") return <div className="native-form-screen space-y-4 pb-4" data-testid="native-time-add-screen">{newEntryForm({ title: TIME_SCREEN_TITLE.add, onCancel: closeAdd })}</div>;
    if (screen === "entry") {
      const teamRows = (team?.entries ?? []).flatMap((entry): ReportRow[] => { const owner = taskById.get(entry.taskId); return owner ? [{ ...entry, taskTitle: owner.title, projectName: projectName(owner), typeName: typeNameOf(timeTypes, entry) }] : []; });
      const entry = entryParam ? entries.find((item) => item.id === entryParam) ?? teamRows.find((item) => item.id === entryParam) ?? null : null;
      const owner = entry && !ownsEntry(entry) ? team?.members.find((member) => member.id === entry.userId)?.name ?? "annan medarbetare" : undefined;
      return <div className="native-form-screen space-y-4 pb-4" data-testid="native-time-entry-screen">
        {entry ? <TimeEntryForm key={entry.id} tasks={tasks} timeTypes={timeTypes} entry={entry} ownerName={owner} currentUserId={currentUserId} isAdmin={isAdmin} ownsEntry={(userId) => Boolean(local) || userId === currentUserId} busy={busy} error={error}
          onSave={async (input, reason) => { if (await save(input, reason)) backInTime("reported"); }} loadHistory={loadHistory} locked={lockedReason(entry)}
          onDelete={async (reason) => { if (await remove(entry.id, reason)) backInTime("reported"); }}
          nativeBar={{ title: TIME_SCREEN_TITLE.entry, onCancel: () => backInTime("reported") }} />
          : loaded ? <ListGroup><ListEmpty>Tidposten finns inte längre.</ListEmpty></ListGroup> : <DelayedSkeleton><ListSkeleton rows={4} title={false} label="Hämtar tidposten…" /></DelayedSkeleton>}
      </div>;
    }
    if (screen === "reported") return <NativeReported entries={reportEntries} taskById={taskById} total={reportSeconds} limit={nativeReportLimit} onMore={() => setNativeReportLimit((value) => value + TIME_PAGE)}
      older={!local && loadedFrom && reportScope === "all" ? { from: loadedFrom, show: showOlder } : null} screenUrl={screenUrl}
      search={reportSearch} onSearch={(value) => { setReportSearch(value); setNativeReportLimit(TIME_PAGE); }}
      filter={{ scope: reportScope, project: reportProject, task: reportTask, projects: reportProjects, tasks: reportTasks,
        onScope: setReportScope, onProject: (value) => { setReportProject(value); setReportTask(""); }, onTask: setReportTask }} />;
    if (screen === "calendar") return <NativeCalendar mode={mode} onMode={setMode} anchor={anchor} onAnchor={setAnchor} onMove={move} days={days} entries={entries} title={title} total={total} taskById={taskById} screenUrl={screenUrl} initialDay={calendarDay} />;
    if (screen === "team") return team ? <>
      <TeamTime native team={team} tasks={tasks} timeTypes={timeTypes} taskById={taskById} busy={busy} onEdit={openEditor} onDelete={openDeleteMarked} lockedReason={lockedReason} screenUrl={screenUrl} onRange={(from, to) => setTeamRange((current) => current.from === from && current.to === to ? current : { from, to })} />
      {/* Månadens tid (2026-10-30): the approver's list for the month, with Godkänn and Påminn. */}
      <TimePeriodPanel native part="team" />
    </>
      : <NativePage><ListGroup><ListEmpty>Du har inte tillgång till teamets tid.</ListEmpty></ListGroup></NativePage>;
    if (screen === "schedule") return <div className="space-y-4 pb-4" data-testid="native-time-schedule-screen">
      {schedule ? <NativeWorkSchedule schedule={schedule} busy={busy} error={error} onSave={saveSchedule} onClose={() => backInTime(null)} timeTypes={!local} workday={workday} onTypesChanged={() => void load()} /> : <ListGroup><ListEmpty>Arbetstiden läses in…</ListEmpty></ListGroup>}
    </div>;
    return <NativeTimeList loaded={loaded} entries={entries} taskById={taskById} anchor={anchor} onWeek={(amount) => setAnchor((current) => addDays(current, amount * 7))} weekTargetMinutes={weeklyTarget} weekRemainingMinutes={weeklyRemaining} weekMinutes={reportedWeekMinutes}
      choices={tasks.filter((task) => !task.archived && task.status !== "COMPLETED" && task.status !== "CANCELLED")} local={Boolean(local)} onChanged={() => { void load(); invalidateWorkspaceCache("/api/time-periods"); }}
      screenUrl={screenUrl} office={reduced ? null : { team: Boolean(team), schedule: Boolean(schedule), exportMenu }}
      period={local ? null : <TimePeriodPanel native part="mine" onChanged={() => void load()} />} />;
  }

  // Teamet (beslut 13, 2026-11-01): the month per person with Godkänn and Påminn, and the team's reported time under it. Without
  // the right the workspace never gets here (lib/workflow/time-tabs.ts); the server checks each read anyway.
  // Förhandsvisning beside Teamets rapporterade tid (PROV, 2026-12-20; beslut 2026-12-13): a press on an entry shows it in the pane –
  // the person, the job, the day, start and end, the type, the note and (for the one who may read it) the history of corrections – with
  // Redigera and Ta bort for the administrator, which open the same dialogs as the list's buttons. Månadens tid is not the pane's list.
  if (tab === "team") return <ListSplit list="team_time" enabled={!local} personId={currentUserId} pane={(open) => {
    const entry = teamEntries.find((row) => teamEntryHref(row) === open.href) ?? null;
    const editable = team?.canEdit === true;
    return <TimeEntryPreview open={open} entry={entry} loaded={loaded} job={entry ? taskById.get(entry.taskId) : undefined}
      person={entry ? team?.members.find((member) => member.id === entry.userId)?.name ?? "Tidigare medarbetare" : undefined}
      actions={entry && editable ? { locked: lockedReason(entry), busy, onEdit: () => openEditor(entry), onDelete: () => openDelete(entry) } : null}
      loadHistory={entry && (editable || entry.userId === currentUserId) ? loadHistory : null} />;
  }}><div className="space-y-6">
    <PageHeader title="Tid" description="Godkänn månaden och följ teamets tid." />
    <ListPreviewProvider value={null}><TimePeriodPanel part="team" /></ListPreviewProvider>
    {teamPanel}
    {dialogs}
  </div></ListSplit>;

  return <div className="space-y-6">
    {/* Opened from a job (Se tiden) the page leads back to it (samband, 2026-10-26). */}
    <PageHeader title="Tid" description="Registrera, flytta och följ din rapporterade tid per arbetsorder och projekt." actions={<>{exportMenu}<ReturnButton /></>} />
    {focusedTask && reportTask === focusedTask.id ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-sm" role="status"><p><span className="font-medium">Tidrapport för:</span> {focusedTask.title}</p><Button type="button" size="sm" variant="outline" onClick={() => setReportTask("")}>Visa all tid</Button></div> : null}

    {/* Half and half (2026-11-02): Månadens tid under Min vecka fills the right column, each column at its own height. */}
    <div className="@container"><div className="grid items-start gap-4 @4xl:grid-cols-2" data-testid="time-columns">
      <Panel className="min-w-0" title="Rapportera tid" description="Fyll i dagens arbete." icon={Clock}>
        {/* What the page explained in a box is the form's help line; Spara tid stands under the fields, never in the card's heading
            row (2026-12-21). */}
        <p className="mb-4 text-xs leading-5 text-muted-foreground" data-detail-min="3">Tid registreras på en arbetsorder eller på ett projekt (projekttid, till exempel projektledning och möten). Tid i en uppgift räknas på dess arbetsorder.</p>
        {newEntryForm()}
      </Panel>
      <div className="grid min-w-0 content-start gap-4">
      <Panel className="min-w-0" icon={CalendarRange} title="Min vecka" description={`Din rapporterade tid ${weekLabel}.`} actions={<PeriodStepper previousLabel="Föregående vecka" nextLabel="Nästa vecka" onPrevious={() => setAnchor((current) => addDays(current, -7))} onNext={() => setAnchor((current) => addDays(current, 7))} />}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <p className="text-3xl font-semibold tabular-nums">{(reportedWeekMinutes / 60).toLocaleString("sv-SE", { maximumFractionDigits: 1 })}<span className="ml-1 text-base font-normal text-muted-foreground">/ {weeklyTarget !== null ? (weeklyTarget / 60).toLocaleString("sv-SE", { maximumFractionDigits: 1 }) : "–"} h</span></p>
          {weeklyTarget !== null ? <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", !weeklyGoalReached && (weeklyRemaining ?? 0) > 0 ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200")} data-testid="time-week-gap">
            {weekGoalText(weeklyGoalReached, weeklyRemaining)}</span> : null}
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${weeklyPercent}%` }} /></div>
        <div className="mt-4 grid grid-cols-5 gap-1">
          {reportedWeek.days.slice(0, 5).map(({ date: day, seconds }) => { const selected = selectedDayKey === dateKey(day); const scale = Math.max(reportedWeek.weekdayPeakSeconds, dailyTargetSeconds); const pct = scale ? Math.round((seconds / scale) * 100) : 0; return <button key={dateKey(day)} type="button" aria-pressed={selected} aria-label={`Visa ${longDay(day)}`} onClick={() => toggleDay(day)} className={cn("flex flex-col items-center gap-1.5 rounded-lg px-1 py-1.5 transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", selected && "bg-secondary")}>
            <span className="text-xs font-medium capitalize text-muted-foreground">{weekdayShort(day)}</span>
            {/* Green once the day reaches its share of the weekly target, blue while below it. */}
            <span className="flex h-16 w-full max-w-10 items-end overflow-hidden rounded-lg bg-muted"><span className={cn("w-full rounded-lg", dailyTargetSeconds && seconds >= dailyTargetSeconds ? "bg-emerald-500" : "bg-primary")} style={{ height: `${seconds ? Math.max(pct, 10) : 0}%` }} /></span>
            <span className="text-xs font-semibold tabular-nums">{hoursLabel(seconds)}</span>
          </button>; })}
        </div>
        {/* Weekend time counts toward the week total and appears only when reported, keeping the weekday layout compact. */}
        {reportedWeek.days.slice(5).some((day) => day.seconds > 0) ? <div className="mt-3 flex flex-wrap items-center gap-2 text-xs" data-testid="weekend-time"><span className="text-muted-foreground">Helg:</span>{reportedWeek.days.slice(5).map(({ date: day, seconds }) => <button key={dateKey(day)} type="button" aria-pressed={selectedDayKey === dateKey(day)} aria-label={`Visa ${longDay(day)}`} onClick={() => toggleDay(day)} className={cn("rounded-lg border px-2.5 py-1 capitalize hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", selectedDayKey === dateKey(day) ? "border-primary/50 bg-secondary" : "bg-card")}>{weekdayShort(day)} {dayOfMonth(day)} · <span className="font-semibold normal-case">{hoursLabel(seconds)}</span></button>)}</div> : null}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs text-muted-foreground">
          {noFixedHours ? <span>Ingen fast arbetstid</span> : weeklyTarget === null ? <span>Ordinarie veckoarbetstid läses in.</span> : <span>Veckomål: {minutes(weeklyTarget * 60)}{schedule?.memberWeeklyWorkMinutes !== null ? " · personligt undantag" : " · företagets standard"}</span>}
          <Button type="button" size="sm" variant="ghost" className="h-auto p-0 font-medium text-primary hover:bg-transparent hover:underline" disabled={!schedule} onClick={() => setScheduleOpen(true)}><Clock />Arbetstid</Button>
        </div>
      </Panel>
      {/* Månadens tid (2026-10-30): send in and approve per month; Cloud only (Local has one user and no approval). */}
      {!local ? <TimePeriodPanel part="mine" onChanged={() => void load()} /> : null}
      </div>
    </div></div>

    {selectedDay ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-sm" role="status"><p><span className="font-medium">Visar:</span> <span className="capitalize">{longDay(selectedDay)}</span></p><Button type="button" size="sm" variant="outline" onClick={() => setSelectedDay(null)}>Visa alla dagar</Button></div> : null}

    {reportedPanel}

    {dialogs}
  </div>;
}

/** An entry of Teamet beside the list: it has no page of its own, so the list's own address with the entry (lib/workflow/app-feel.ts, team_time). */
const teamEntryHref = (entry: { id: string }) => `/?view=time&tab=team&entry=${encodeURIComponent(entry.id)}`;

/**
 * The pane beside Teamets rapporterade tid (ListPreviewPane): who, on what, when and how long, the type and the note, and the entry's
 * history of corrections. It shows; Redigera and Ta bort open the page's own dialogs, for the administrator only (as the list's buttons).
 */
function TimeEntryPreview({ open, entry, loaded, job, person, actions, loadHistory }: {
  open: ListSplitPane; entry: ReportRow | null; loaded: boolean; job?: TimeTask; person?: string;
  actions: { locked: string; busy: boolean; onEdit: () => void; onDelete: () => void } | null;
  /** Null where the server gives the person no history of the entry (another's entry without the right to correct it). */
  loadHistory: ((entryId: string) => Promise<TimeEntryEvent[]> | TimeEntryEvent[]) | null;
}) {
  const shared = { focusKey: open.focusKey, onClose: open.onClose, testId: "team-time-pane" } as const;
  if (!entry) return <ListPreviewPane kind="Tidpost" title="Tidpost" {...shared} loading={loaded ? undefined : "Hämtar tidposten…"}
    error={loaded ? "Tidposten finns inte i listan längre. Den kan vara borttagen, eller ligga utanför den valda perioden." : undefined} />;
  const project = job?.kind === "PROJECT";
  return <ListPreviewPane kind="Tidpost" title={entry.taskTitle} {...shared}
    badges={entry.corrected ? <StatusPill tone="warning">Korrigerad</StatusPill> : undefined}
    controls={actions ? <div className="space-y-1" data-testid="team-time-pane-actions"><div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" disabledReason={actions.locked} onClick={actions.onEdit} data-testid="team-time-pane-edit"><Pencil />Redigera</Button>
      <Button type="button" variant="ghost" className="text-destructive" disabled={actions.busy} disabledReason={actions.locked} onClick={actions.onDelete} data-testid="team-time-pane-delete"><Trash2 />Ta bort</Button>
    </div><DisabledReason id={`team-time-pane-locked-${entry.id}`} reason={actions.locked} /></div> : undefined}
    facts={[
      person ? { label: "Medarbetare", value: person } : null,
      { label: "Tid", value: minutes(entry.durationSec) },
      { label: "Datum", value: formatSwedish(entry.startedAt, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) },
      { label: "Start och slut", value: `${formatSwedishTime(entry.startedAt)}–${entry.endedAt ? formatSwedishTime(entry.endedAt) : "pågår"}` },
      { label: project ? "Projekttid" : "Arbetsorder", value: job ? <Link href={jobHref(job.id, job.kind)} className="text-primary hover:underline">{job.title}</Link> : entry.taskTitle },
      project ? null : { label: "Projekt", value: entry.projectName },
      entry.typeName ? { label: "Tidstyp", value: entry.typeName } : null,
    ]}>
    {entry.note.trim() ? <section><p className="text-xs font-medium text-muted-foreground">Anteckning</p><div className="mt-1"><PreviewText>{entry.note}</PreviewText></div></section> : null}
    {/* Read again after a save (updatedAt), so a correction made in Redigera is in it at once. */}
    {loadHistory ? <TimeEntryHistory key={`${entry.id}-${entry.updatedAt}`} entryId={entry.id} loadHistory={loadHistory} open /> : null}
  </ListPreviewPane>;
}

/** The page of what the time is on: a work order (or an older Local task), or the project itself (Projekttid). */
const jobHref = (taskId: string, kind: string) => kind === "PROJECT" ? `/?view=project&projectId=${encodeURIComponent(taskId)}` : `/?view=workflow_task&taskId=${encodeURIComponent(taskId)}&taskType=${encodeURIComponent(kind)}`;

/** Teamets period (2026-12-16): the last twelve months as choices beside the last 90 days and Egna datum. */
const TEAM_MONTHS = Array.from({ length: 12 }, (_, back) => {
  const first = startOfSwedishMonth(new Date(), -back);
  const label = formatSwedish(first, { month: "long", year: "numeric" });
  return { value: dateKey(first).slice(0, 7), label: label.charAt(0).toLocaleUpperCase("sv-SE") + label.slice(1), from: dateKey(first), to: dateKey(addDays(startOfSwedishMonth(first, 1), -1)) };
});

/** Välj jobb gets a search from this many choices (användartest 2026-10-31, F4). */
const SEARCH_CHOICES_FROM = 12;

/**
 * Tid on a phone at level 1 (Nivå 1 på mobil, 2026-10-09): the large title with today's total, the running timer
 * with Stoppa (or Starta tid on the last job), Lägg till tid, the week as one group per day – rows with the job, the time
 * and a chevron to the job – and Mer with the page's own panels as screens. Starting asks the server like the job's own
 * button; a refusal (the risk step, the role's level) says why and leads to the job.
 */
function NativeTimeList({ loaded, entries, taskById, anchor, onWeek, weekMinutes, weekTargetMinutes, weekRemainingMinutes, choices, local, onChanged, screenUrl, office, period }: {
  /** Månadens tid (2026-10-30): the person's month and Skicka in (Cloud only). */
  period?: ReactNode;
  /** The time has been read; before that the groups under the tiles are the list's grey shape (stabil sidladdning). */
  loaded: boolean;
  entries: ReportRow[]; taskById: Map<string, TimeTask>; anchor: Date; onWeek: (amount: number) => void;
  weekMinutes: number; weekTargetMinutes: number | null; weekRemainingMinutes: number | null;
  choices: TimeTask[]; local: boolean; onChanged: () => void;
  screenUrl: (screen: TimeScreen | null) => string;
  /** The office's parts, given with Visa mer (content level 3, A2); null tells the page's button there is more. */
  office: { team: boolean; schedule: boolean; exportMenu: ReactNode } | null;
}) {
  const router = useRouter();
  // Starta tid says which job it starts, and the job can be changed (2026-10-12).
  const [chosenId, setChosenId] = useState("");
  // Mina jobb, Senaste and Alla jobb, never cut off, with a search when the list is long (användartest 2026-10-31, F4).
  const [jobSearch, setJobSearch] = useState("");
  const searchable = choices.length > SEARCH_CHOICES_FROM;
  const shownChoices = searchable ? searchTimeChoices(choices, jobSearch) : choices;
  const groupedChoices = groupTimeChoices(shownChoices);
  // No job is preselected (2026-10-18): the person picks the job; a single open job (or a single match) is the only choice there is.
  const startTask = choices.find((task) => task.id === chosenId) ?? (shownChoices.length === 1 ? shownChoices[0] : null);
  const source = useRunningTimers();
  const running = source?.timers[0] ?? null;
  const offset = source?.clockOffsetMs ?? 0;
  const [now, setNow] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(new Date(Date.now() + offset));
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [running, offset]);
  const today = dateKey(now);
  const todaySeconds = entries.filter((entry) => dateKey(entry.startedAt) === today).reduce((sum, entry) => sum + (entry.endedAt ? entry.durationSec : timerElapsedSeconds(entry.startedAt, now)), 0);
  const weekStart = monday(anchor);
  const weekDays = Array.from({ length: 7 }, (_, index) => dateKey(addDays(weekStart, index)));
  const groups = timeDayGroups(entries, (entry) => dateKey(entry.startedAt), weekDays, today);
  const thisWeek = weekDays.includes(dateKey(new Date()));
  const hours = (value: number) => (value / 60).toLocaleString("sv-SE", { maximumFractionDigits: 1 });
  const weekLine = weekTargetMinutes === null ? `${hours(weekMinutes)} h` : `${hours(weekMinutes)} av ${hours(weekTargetMinutes)} h · ${weekGoalText(weekMinutes >= weekTargetMinutes, weekRemainingMinutes).toLocaleLowerCase("sv-SE")}`;
  const { allowStop, element: shortStopCard } = useShortStopGuard();
  // Starting while the time runs on another job asks first (2026-10-12); the server then switches with the answer.
  const { allowStart, element: switchCard } = useStartTimerGuard();
  async function pause() {
    if (!source || !running) return;
    const choice = await allowStop(running.startedAt, offset);
    if (!choice) return;
    setBusy(true);
    try { announceTimerChange(await source.pause(running, choice)); onChanged(); announce(stopMessage(choice)); }
    catch (issue) { announce((issue as Error).message, true); }
    finally { setBusy(false); }
  }
  async function start() {
    if (!startTask) return;
    const choice = await allowStart({ taskId: startTask.id, title: startTask.title });
    if (!choice) return;
    setBusy(true);
    try {
      // Projekttid starts through Tid's route, a work order's through its job (one running timer per person either way).
      const result = startTask.kind === "PROJECT"
        ? await api<{ stopped?: StoppedTimer[] }>("/api/workflow-time", { method: "POST", body: JSON.stringify({ action: "project_timer", projectId: startTask.id, command: "START", keepShort: choice.keepShort }) })
        : await api<{ stopped?: StoppedTimer[] }>("/api/workflow-tasks", { method: "POST", body: JSON.stringify({ action: "timer", id: startTask.id, command: "START", keepShort: choice.keepShort }) });
      announceTimerChange(result.stopped ?? []); onChanged();
    } catch (issue) { announce((issue as Error).message, true, [{ label: "Öppna arbetsordern", run: () => router.push(jobHref(startTask.id, startTask.kind)) }]); }
    finally { setBusy(false); }
  }
  // M2 (2026-10-12): the two usual choices as big tiles, the timer and Kalender as rows. Teamets tid, Arbetstid and
  // Exportera are office functions that live in level 2 (plan step 5); on a phone they follow the week with Visa mer (A2).
  return <NativeMenuPage testId="native-time"
    tiles={[
      { title: "Rapportera tid", subtitle: `I dag: ${minutes(todaySeconds)}`, type: "time", icon: Plus, href: screenUrl("add"), testId: "native-time-add" },
      { title: "Rapporterad tid", subtitle: "Sök och ändra", type: "time", icon: ListChecks, href: screenUrl("reported"), testId: "native-time-reported" },
    ]}>
    {/* Until the time is read, the groups under the tiles are one grey shape, so the job picker, the week and the days do
        not come in one after the other and push each other down (stabil sidladdning, 2026-10-23: 58 px on a phone). */}
    {!loaded ? <DelayedSkeleton testId="native-time-loading"><ListSkeleton rows={4} title={false} label="Hämtar tid…" /></DelayedSkeleton> : <>
    <ListGroup testId="native-time-timer">
      {shortStopCard}{switchCard}
      {running ? <div role="listitem"><NativeTimerCard clock={formatTimerClock(timerElapsedSeconds(running.startedAt, now))} title={running.taskTitle} href={jobHref(running.taskId, running.kind)} busy={busy} onStop={() => void pause()} testId="native-time-running" stopTestId="native-time-pause" /></div>
        : choices.length ? <>
          {searchable ? <div role="listitem" className="px-4 pt-3"><NativeSearch value={jobSearch} onChange={setJobSearch} label="Sök arbetsorder" placeholder="Sök arbetsorder eller projekt" /></div> : null}
          {searchable && !shownChoices.length ? <ListEmpty>Ingen arbetsorder matchar sökningen.</ListEmpty> : null}
          {shownChoices.length > 1 || (startTask && !shownChoices.some((task) => task.id === startTask.id)) ? <NativePickerRow label="Arbetsorder" display={startTask ? optionLabel(startTask, choices) : "Välj arbetsorder"} stacked testId="native-time-start-job">
            <select aria-label="Arbetsorder att starta tid på" value={startTask?.id ?? ""} onChange={(event) => setChosenId(event.target.value)}>{startTask ? null : <option value="" disabled>Välj arbetsorder</option>}
              {startTask && !shownChoices.some((task) => task.id === startTask.id) ? <option value={startTask.id}>{optionLabel(startTask, choices)}</option> : null}
              {([["Mina arbetsordrar", groupedChoices.mine], ["Senast rapporterade", groupedChoices.recent], [groupedChoices.mine.length || groupedChoices.recent.length ? "Alla arbetsordrar" : "", groupedChoices.rest]] as const).map(([label, group]) => !group.length ? null
                : label ? <optgroup key={label} label={label}>{group.map((task) => <option key={task.id} value={task.id}>{optionLabel(task, choices)}</option>)}</optgroup>
                : group.map((task) => <option key={task.id} value={task.id}>{optionLabel(task, choices)}</option>))}
            </select>
          </NativePickerRow> : null}
          {!startTask ? null : local
            ? <ListRow type="time" icon={Play} title="Starta tid" subtitle={startTask.title} href={jobHref(startTask.id, startTask.kind)} testId="native-time-start" />
            : <ListRow type="time" icon={Play} title={busy ? "Startar…" : "Starta tid"} subtitle={startTask.title} onClick={() => { if (!busy) void start(); }} chevron={false} testId="native-time-start" />}
        </> : null}
      <ListRow type="neutral" icon={CalendarDays} title="Kalender" subtitle="Månad, vecka och dag" href={screenUrl("calendar")} testId="native-time-calendar" />
    </ListGroup>
    <ListGroup title={thisWeek ? "Denna vecka" : "Vecka"} testId="native-time-week">
      <ListRow type="time" icon={CalendarDays} title={`${formatSwedish(weekStart, { day: "numeric", month: "short" })}–${formatSwedish(addDays(weekStart, 6), { day: "numeric", month: "short" })}`} subtitle={weekLine} chevron={false}
        accessory={<><IconButton label="Föregående vecka" onClick={() => onWeek(-1)}><ChevronLeft /></IconButton><IconButton label="Nästa vecka" onClick={() => onWeek(1)}><ChevronRight /></IconButton></>} />
    </ListGroup>
    {groups.length ? groups.map((group) => <ListGroup key={group.day} title={`${longDay(fromSwedishDateInput(group.day)!)}${group.seconds ? ` · ${minutes(group.seconds)}` : ""}`} testId="native-time-day">
      {group.items.length ? group.items.map((entry) => { const kind = taskById.get(entry.taskId)?.kind ?? "FORM"; return <ListRow key={entry.id} type={typeOfTaskKind(kind)} title={entry.taskTitle} testId="native-time-row"
        subtitle={`${formatSwedishTime(entry.startedAt)}–${entry.endedAt ? formatSwedishTime(entry.endedAt) : "pågår"} · ${entry.projectName}${entry.typeName ? ` · ${entry.typeName}` : ""}${entry.note ? ` · ${entry.note}` : ""}`}
        value={entry.endedAt ? hoursLabel(entry.durationSec) : "Pågår"} href={jobHref(entry.taskId, kind)} />; })
        : <ListEmpty>Ingen tid i dag ännu.</ListEmpty>}
    </ListGroup>) : <ListGroup><ListEmpty>Ingen tid rapporterad den här veckan.</ListEmpty></ListGroup>}
    {office ? <>
      {office.team || office.schedule ? <ListGroup title="Mer" testId="native-time-office">
        {office.team ? <ListRow type="time" icon={Users} title={TIME_SCREEN_TITLE.team} subtitle="Godkänn och följ teamets tid" href={timeTabHref("team")} testId="native-time-team" /> : null}
        {office.team ? <ListRow type="time" icon={FileSpreadsheet} title="Lön och export" subtitle="Löneunderlag och fil till lönesystemet" href={timeTabHref("payroll")} testId="native-time-payroll" /> : null}
        {office.schedule ? <ListRow type="time" icon={CalendarDays} title={TIME_SCREEN_TITLE.schedule} subtitle="Ordinarie veckoarbetstid" href={screenUrl("schedule")} testId="native-time-schedule" /> : null}
      </ListGroup> : null}
      <NativeActions testId="native-time-export">{office.exportMenu}</NativeActions>
    </> : null}
    {/* The office's rows are behind Visa mer; the marker at both levels keeps Visa mindre (2026-12-08). */}
    <ShowMoreMarker />
    {/* Månadens tid last: it reads its month on its own, so nothing below it moves when it appears (fasta platser, 2026-10-30). */}
    {period}
    </>}
  </NativeMenuPage>;
}

/** A time entry as a row: the job (two lines when long), the time span and the project, the duration to the right. */
function entryRow(entry: ReportRow, taskById: Map<string, TimeTask>, href: string | undefined, person?: string) {
  const kind = taskById.get(entry.taskId)?.kind ?? "FORM";
  const span = `${formatSwedishTime(entry.startedAt)}–${entry.endedAt ? formatSwedishTime(entry.endedAt) : "pågår"}`;
  return <ListRow key={entry.id} type={typeOfTaskKind(kind)} title={entry.taskTitle} twoLines href={href} testId="native-time-entry-row"
    subtitle={[person, span, entry.projectName, entry.typeName, entry.note].filter(Boolean).join(" · ")}
    pill={entry.corrected ? { label: "Korrigerad", tone: "warning" } : null}
    value={entry.endedAt ? hoursLabel(entry.durationSec) : "Pågår"} />;
}

type ReportFilter = {
  scope: "all" | "visible"; project: string; task: string; projects: string[]; tasks: TimeTask[];
  onScope: (value: "all" | "visible") => void; onProject: (value: string) => void; onTask: (value: string) => void;
};

/**
 * Rapporterad tid at level 1 (2026-10-09: "en ruta i rutan", filters over the whole first screen, a squeezed
 * table): one page that scrolls, the top bar's title only, a search field, the filters folded behind one Filter row,
 * then the entries grouped by day as rows. A row opens the entry's own screen, where it is changed or removed.
 */
function NativeReported({ entries, taskById, total, limit, onMore, older, screenUrl, search, onSearch, filter }: {
  entries: ReportRow[]; taskById: Map<string, TimeTask>; total: number; limit: number; onMore: () => void;
  older: { from: string; show: () => void } | null; screenUrl: (screen: TimeScreen | null, entry?: string) => string;
  search: string; onSearch: (value: string) => void; filter: ReportFilter;
}) {
  const [showFilter, setShowFilter] = useState(false);
  const taskName = filter.tasks.find((task) => task.id === filter.task)?.title;
  const summary = [filter.scope === "visible" ? "Kalenderns period" : "", filter.project, taskName].filter(Boolean).join(" · ");
  const groups = entriesByDay(entries.slice(0, limit), (entry) => dateKey(entry.startedAt));
  return <NativePage testId="native-time-reported">
    <NativeSearch value={search} onChange={onSearch} label="Sök i rapporterad tid" placeholder="Sök uppgift, projekt eller anteckning" />
    <ListGroup testId="native-time-filter">
      <ListRow type="neutral" icon={SlidersHorizontal} title="Filter" value={summary || "Alla"} onClick={() => setShowFilter((open) => !open)} chevron={false}
        ariaLabel={showFilter ? "Dölj filter" : "Visa filter"} testId="native-time-filter-toggle" />
      {showFilter ? <>
        <NativePickerRow label="Tidsperiod" display={filter.scope === "visible" ? "Kalenderns period" : "Alla datum"}>
          <select aria-label="Tidsperiod" value={filter.scope} onChange={(event) => filter.onScope(event.target.value as "all" | "visible")}><option value="all">Alla datum</option><option value="visible">Kalenderns period</option></select>
        </NativePickerRow>
        <NativePickerRow label="Projekt" display={filter.project || "Alla projekt"}>
          <select aria-label="Projekt" value={filter.project} onChange={(event) => filter.onProject(event.target.value)}><option value="">Alla projekt</option>{filter.projects.map((project) => <option key={project} value={project}>{project}</option>)}</select>
        </NativePickerRow>
        <NativePickerRow label="Uppgift" display={taskName ?? "Alla uppgifter"} stacked>
          <select aria-label="Uppgift" value={filter.task} onChange={(event) => filter.onTask(event.target.value)}><option value="">Alla uppgifter</option>{filter.tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}</select>
        </NativePickerRow>
        {summary ? <ListRow title={<span className="text-primary">Rensa filter</span>} chevron={false} onClick={() => { filter.onScope("all"); filter.onProject(""); filter.onTask(""); }} testId="native-time-filter-clear" /> : null}
      </> : null}
    </ListGroup>
    <p className="px-4 pt-3 text-xs text-muted-foreground" role="status">{entryCount(entries.length)} · totalt <span className="font-medium text-foreground">{minutes(total)}</span></p>
    {groups.length ? groups.map((group) => <ListGroup key={group.day} title={`${longDay(fromSwedishDateInput(group.day)!)} · ${minutes(group.seconds)}`} testId="native-time-reported-day">
      {group.items.map((entry) => entryRow(entry, taskById, screenUrl("entry", entry.id)))}
    </ListGroup>) : <ListGroup><ListEmpty>Inga tidposter matchar sökningen och filtret.</ListEmpty></ListGroup>}
    {entries.length > limit ? <ListGroup><ListRow title={<span className="text-primary">Visa fler tidposter</span>} chevron={false} onClick={onMore} testId="native-time-more-entries" /></ListGroup>
      : older ? <ListGroup footer={`Visar tid från ${older.from}.`}><ListRow title={<span className="text-primary">Visa äldre tid</span>} chevron={false} onClick={older.show} testId="native-time-older" /></ListGroup> : null}
  </NativePage>;
}

/**
 * Kalender at level 1 (2026-10-12): Månad is a real calendar (NativeMonthGrid, hours per day; a day pressed shows its
 * entries under the grid), Vecka is the week's days as rows (a day opens Dag), Dag is the day's entries as a list.
 */
function NativeCalendar({ mode, onMode, anchor, onAnchor, onMove, days, entries, title, total, taskById, screenUrl, initialDay }: {
  mode: CalendarMode; onMode: (mode: CalendarMode) => void; anchor: Date; onAnchor: (day: Date) => void; onMove: (amount: number) => void;
  days: Date[]; entries: ReportRow[]; title: string; total: number; taskById: Map<string, TimeTask>; screenUrl: (screen: TimeScreen | null, entry?: string, date?: string) => string;
  /** The day to show first (back from Lägg till tid on that day). */ initialDay?: string | null;
}) {
  const today = dateKey(new Date());
  const anchorKey = dateKey(anchor);
  const [picked, setPicked] = useState<string | null>(initialDay ?? null);
  const seconds = new Map<string, number>();
  for (const entry of entries) { const day = dateKey(entry.startedAt); seconds.set(day, (seconds.get(day) ?? 0) + entry.durationSec); }
  const openDay = (day: Date) => { onAnchor(day); onMode("day"); };
  const dayRow = (day: Date) => { const key = dateKey(day); return <ListRow key={key} title={firstUpper(longDay(day))}
    subtitle={key === today ? "I dag" : undefined} value={hoursLabel(seconds.get(key) ?? 0)} onClick={() => openDay(day)} testId="native-calendar-day" />; };
  // The chosen day of the month grid: the person's own press if it is in the shown month, otherwise today if it is there.
  const selected = picked && picked.slice(0, 7) === anchorKey.slice(0, 7) ? picked : today.slice(0, 7) === anchorKey.slice(0, 7) ? today : null;
  const dayEntries = mode === "day" ? entries.filter((entry) => dateKey(entry.startedAt) === anchorKey)
    : mode === "month" && selected ? entries.filter((entry) => dateKey(entry.startedAt) === selected) : [];
  // The day's entries, and Lägg till tid with the day filled in as a row under them – also on a day that already has
  // time (2026-10-12); Spara leads back here, to the same day.
  const dayList = (day: string, items: ReportRow[]) => <>
    {items.length ? items.map((entry) => entryRow(entry, taskById, screenUrl("entry", entry.id))) : <ListEmpty>Ingen tid den här dagen.</ListEmpty>}
    <ListRow type="time" icon={Plus} title="Lägg till tid" href={screenUrl("add", undefined, day)} testId="native-calendar-add" />
  </>;
  const values: Record<string, number> = {};
  seconds.forEach((value, key) => { values[key] = value; });
  return <NativePage testId="native-time-calendar">
    <div className="flex justify-center pb-1 pt-2">
      <NativeSegmented label="Visa" value={mode} onChange={onMode} testId="native-calendar-mode" options={[["month", "Månad"], ["week", "Vecka"], ["day", "Dag"]] as const} />
    </div>
    {mode === "month" ? <>
      <NativeMonthGrid anchor={anchorKey} today={today} selected={selected} values={values} testId="native-calendar-month"
        onSelect={setPicked} onMoveMonth={onMove} onToday={() => { setPicked(today); onAnchor(new Date()); }} />
      <ListGroup title={selected ? firstUpper(longDay(fromSwedishDateInput(selected)!)) : "Dag"} footer={`${minutes(total)} rapporterat i månaden`} testId="native-calendar-day-entries">
        {!selected ? <ListEmpty>Tryck på en dag för att se tiden.</ListEmpty> : dayList(selected, dayEntries)}
      </ListGroup>
    </> : <ListGroup>
      <ListRow type="time" icon={CalendarDays} title={firstUpper(title)} subtitle={`${minutes(total)} rapporterat`} chevron={false} testId="native-calendar-period"
        accessory={<>
          <IconButton label="Föregående period" onClick={() => onMove(-1)}><ChevronLeft /></IconButton>
          <Button type="button" size="sm" variant="ghost" className="px-2 text-primary" onClick={() => onAnchor(new Date())}>I dag</Button>
          <IconButton label="Nästa period" onClick={() => onMove(1)}><ChevronRight /></IconButton>
        </>} />
    </ListGroup>}
    {mode === "week" ? <ListGroup title="Dagar" testId="native-calendar-week">{days.map(dayRow)}</ListGroup> : null}
    {mode === "day" ? <ListGroup title={firstUpper(longDay(anchor))} testId="native-calendar-day-entries">
      {dayList(anchorKey, dayEntries)}
    </ListGroup> : null}
  </NativePage>;
}

function TeamTime({ team, tasks, timeTypes, taskById, busy, onEdit, onDelete, lockedReason, onRange, native = false, screenUrl, previewHref }: { /** The entry beside the list (Förhandsvisning, PROV 2026-12-20); Local has none. */ previewHref?: (entry: ReportRow) => string; team: TimeTeam; tasks: TimeTask[]; timeTypes: readonly TimeTypeView[]; taskById: Map<string, TimeTask>; busy: boolean; onEdit: (entry: ReportRow) => void; onDelete: (list: TimeMarks) => void; lockedReason: (entry: ReportRow) => string; onRange?: (from: string, to: string) => void;
  /** Level 1 on a phone: a list of rows grouped by day, the filters folded behind one row, an entry on its own screen. */ native?: boolean; screenUrl?: (screen: TimeScreen | null, entry?: string) => string }) {
  const [showFilter, setShowFilter] = useState(false);
  const [person, setPerson] = useState("");
  const [project, setProject] = useState("");
  const [task, setTask] = useState("");
  const [type, setType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(TIME_PAGE);
  // The computer's list (2026-12-16): search, chips, sort, the view and the period the server reads.
  const [search, setSearch] = useState("");
  const [chip, setChip] = useState<TimeChip>("all");
  const [sort, setSort] = useState<TimeSort>("newest");
  const [view, setView] = useTimeListView("team");
  const [periodChoice, setPeriodChoice] = useState("");
  const [calendarMode, setCalendarMode] = useState<CalendarMode>("month");
  const [calendarAnchor, setCalendarAnchor] = useState(() => new Date());
  // Ask the server for the chosen period once the dates settle; without Från it sends the last 90 days.
  useEffect(() => { if (!onRange) return; const timer = setTimeout(() => onRange(from, to), 300); return () => clearTimeout(timer); }, [from, to, onRange]);
  const names = useMemo(() => new Map(team.members.map((member) => [member.id, member.name])), [team.members]);
  const rows = useMemo(() => team.entries.flatMap((entry): ReportRow[] => { const owner = taskById.get(entry.taskId); return owner ? [{ ...entry, taskTitle: owner.title, projectName: projectName(owner), typeName: typeNameOf(timeTypes, entry) }] : []; }).sort((a, b) => b.startedAt.localeCompare(a.startedAt)), [taskById, team.entries, timeTypes]);
  // Tidstyp filter (2026-10-29): by the type's id; an entry without a type is the standard type.
  const typeOptions = useMemo(() => [...timeTypes].sort((a, b) => a.sortOrder - b.sortOrder), [timeTypes]);
  const projects = useMemo(() => [...new Set(tasks.map(projectName))].sort(), [tasks]);
  const filtered = useMemo(() => rows.filter((entry) => {
    const day = dateKey(new Date(entry.startedAt));
    return (!person || entry.userId === person) && (!project || entry.projectName === project) && (!task || entry.taskId === task) && (!type || resolveTimeType(timeTypes, entry.timeTypeId)?.id === type) && (!from || day >= from) && (!to || day <= to);
  }), [from, person, project, rows, task, to, type, timeTypes]);
  const totalSeconds = filtered.reduce((sum, entry) => sum + entry.durationSec, 0);
  const personName = (userId: string) => names.get(userId) ?? "Tidigare medarbetare";
  // Teamet without admin rights reads the team's time; correcting it stays with admins (2026-10-28).
  const editable = team.canEdit === true;
  const exportCsv = () => downloadCsv("teamets-tidrapport.csv", [csvHeader(timeTypes, true), ...filtered.map((entry) => csvRow(entry, timeTypes, personName(entry.userId)))]);
  const typeName = typeOptions.find((item) => item.id === type)?.name;
  const needle = search.trim();
  const listed = filtered.filter((entry) => timeChipMatches(chip, entry) && (!needle || listSearchMatches(needle, [entry.taskTitle, entry.projectName, entry.note, entry.typeName, personName(entry.userId)])));
  const shownRows = sortTimeRows(listed, sort, personName);
  // Markera flera (2026-12-21): as Min tid's list, for the one who may correct the team's time; a locked entry has no box.
  const teamName = (entry: ReportRow) => `${personName(entry.userId)}: ${entryName(entry)}`;
  const list = useListMarks({ items: shownRows.slice(0, limit), idOf: (entry) => entry.id, nameOf: teamName, can: (entry) => editable && !lockedReason(entry) });
  if (native && screenUrl) {
    const taskName = tasks.find((item) => item.id === task)?.title;
    const summary = [person ? personName(person) : "", project, taskName, typeName, from || to ? `${from || "…"} – ${to || "…"}` : ""].filter(Boolean).join(" · ");
    return <NativePage testId="native-time-team-list">
      <ListGroup testId="native-team-filter">
        <ListRow type="neutral" icon={SlidersHorizontal} title="Filter" value={summary || "Alla"} onClick={() => setShowFilter((open) => !open)} chevron={false} ariaLabel={showFilter ? "Dölj filter" : "Visa filter"} testId="native-team-filter-toggle" />
        {showFilter ? <>
          <NativePickerRow label="Medarbetare" display={person ? personName(person) : "Alla medarbetare"}>
            <select aria-label="Teamets medarbetare" value={person} onChange={(event) => setPerson(event.target.value)}><option value="">Alla medarbetare</option>{team.members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select>
          </NativePickerRow>
          <NativePickerRow label="Projekt" display={project || "Alla projekt"}>
            <select aria-label="Teamets projekt" value={project} onChange={(event) => { setProject(event.target.value); setTask(""); }}><option value="">Alla projekt</option>{projects.map((name) => <option key={name} value={name}>{name}</option>)}</select>
          </NativePickerRow>
          <NativePickerRow label="Uppgift" display={taskName ?? "Alla uppgifter"} stacked>
            <select aria-label="Teamets uppgift" value={task} onChange={(event) => setTask(event.target.value)}><option value="">Alla uppgifter</option>{tasks.filter((item) => !project || projectName(item) === project).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select>
          </NativePickerRow>
          {typeOptions.length ? <NativePickerRow label="Tidstyp" display={typeName ?? "Alla tidstyper"}>
            <select aria-label="Teamets tidstyp" value={type} onChange={(event) => setType(event.target.value)}><option value="">Alla tidstyper</option>{typeOptions.map((item) => <option key={item.id} value={item.id}>{item.name}{item.active ? "" : " (avstängd)"}</option>)}</select>
          </NativePickerRow> : null}
          <NativePickerRow label="Från" display={from || (team.from ? `${team.from} (standard)` : "Senaste 90 dagarna")}>
            <input type="date" aria-label="Teamets tid från" value={from} onChange={(event) => setFrom(event.target.value)} />
          </NativePickerRow>
          <NativePickerRow label="Till" display={to || "I dag"}>
            <input type="date" aria-label="Teamets tid till" value={to} onChange={(event) => setTo(event.target.value)} />
          </NativePickerRow>
          {summary ? <ListRow title={<span className="text-primary">Rensa filter</span>} chevron={false} onClick={() => { setPerson(""); setProject(""); setTask(""); setType(""); setFrom(""); setTo(""); }} /> : null}
        </> : null}
      </ListGroup>
      <p className="px-4 pt-3 text-xs text-muted-foreground" role="status">{entryCount(filtered.length)} · totalt <span className="font-medium text-foreground">{minutes(totalSeconds)}</span></p>
      {filtered.length ? entriesByDay(filtered.slice(0, limit), (entry) => dateKey(entry.startedAt)).map((group) => <ListGroup key={group.day} title={`${longDay(fromSwedishDateInput(group.day)!)} · ${minutes(group.seconds)}`} testId="native-team-day">
        {group.items.map((entry) => entryRow(entry, taskById, editable ? screenUrl("entry", entry.id) : undefined, personName(entry.userId)))}
      </ListGroup>) : <ListGroup><ListEmpty>Inga tidposter matchar filtret.</ListEmpty></ListGroup>}
      {filtered.length > limit ? <ListGroup><ListRow title={<span className="text-primary">Visa fler tidposter</span>} chevron={false} onClick={() => setLimit((value) => value + TIME_PAGE)} /></ListGroup> : null}
      <ListGroup footer="Medarbetarnas tid med filtret ovan, som en fil som öppnas i Excel.">
        <ListRow type="neutral" icon={FileDown} title="Exportera" subtitle={filtered.length ? `${entryCount(filtered.length)} som CSV-fil` : "Inget att exportera"} onClick={filtered.length ? exportCsv : undefined} chevron={false} testId="native-team-export" />
      </ListGroup>
    </NativePage>;
  }
  // Teamets rapporterade tid in the lists' pattern (2026-12-16: "sök, välj person, filtrera och summera"): the chips with counts,
  // the search, Medarbetare, Projekt, Uppgift, Tidstyp and the period the server reads, the sort and Rader | Kort | Kalender; the sum per
  // person under it chooses the person. Correcting stays with admins (`editable`), as before.
  const listedSeconds = listed.reduce((sum, entry) => sum + entry.durationSec, 0);
  const teamParts: TimeRowParts<ReportRow> = {
    person: (entry) => personName(entry.userId),
    lead: (entry) => <MemberInitials id={entry.userId} name={personName(entry.userId)} />,
    badge: (entry) => entry.corrected ? "Korrigerad" : null,
    href: previewHref,
    reason: (entry) => editable && lockedReason(entry) ? <DisabledReason id={`team-time-locked-${entry.id}`} reason={lockedReason(entry)} className="mt-1" /> : null,
    marks: list.marks, name: teamName,
    head: (cards) => timeMarksHead({ list, testId: "team-time", cards, busy, onEdit, onDelete }),
    onOpen: (entry) => editable && !lockedReason(entry) ? () => onEdit(entry) : undefined,
  };
  const choosePeriod = (value: string) => {
    setPeriodChoice(value); setLimit(TIME_PAGE);
    const month = TEAM_MONTHS.find((item) => item.value === value);
    if (month) { setFrom(month.from); setTo(month.to); } else if (value === "") { setFrom(""); setTo(""); }
  };
  const exportCsvShown = () => downloadCsv("teamets-tidrapport.csv", [csvHeader(timeTypes, true), ...shownRows.map((entry) => csvRow(entry, timeTypes, personName(entry.userId)))]);
  return <ListPanel foldKey="time-team-entries" className="@container" title="Teamets rapporterade tid" count={listed.length} description={editable ? "Alla medarbetares tid. Administratörer kan korrigera poster, och den som ändrar någon annans tid måste skriva en kommentar." : "Alla medarbetares tid."} icon={UserRoundCheck} actions={<ExportMenu title="Exportera teamets tid" description={`${shownRows.length} poster med nuvarande filter. Filen öppnas i Excel.`} disabled={!shownRows.length} testId="team-export-menu"
    formats={[{ id: "csv", label: "CSV", icon: FileSpreadsheet, primary: true, run: exportCsvShown }]} />}>
    {/* Distinct accessible names: the personal list's Projekt/Arbetsorder are other filters. */}
    <ListFilterBar testId="team-time-filter" label="Sök och filtrera teamets tid"
      chips={{ label: "Visa teamets tid", chips: timeChips(filtered, ["today", "week", "month", "corrected", "all"]), value: chip, onChange: (value) => { setChip(value); setLimit(TIME_PAGE); }, testId: "team-time-chips" }}
      search={{ label: "Sök i teamets tid", placeholder: "Sök medarbetare, arbetsorder, projekt eller anteckning", value: search, onChange: (value) => { setSearch(value); setLimit(TIME_PAGE); }, testId: "team-time-search" }}
      extras={[
        { key: "person", label: "Teamets medarbetare", testId: "team-time-person", value: person, onChange: (value) => { setPerson(value); setLimit(TIME_PAGE); }, options: [{ value: "", label: "Alla medarbetare" }, ...team.members.map((member) => ({ value: member.id, label: member.name }))] },
        { key: "project", label: "Teamets projekt", value: project, onChange: (value) => { setProject(value); setTask(""); }, options: [{ value: "", label: "Alla projekt" }, ...projects.map((name) => ({ value: name, label: name }))] },
        { key: "task", label: "Teamets uppgift", value: task, onChange: setTask, options: [{ value: "", label: "Alla uppgifter" }, ...tasks.filter((item) => !project || projectName(item) === project).map((item) => ({ value: item.id, label: item.title }))] },
        ...(typeOptions.length ? [{ key: "type", label: "Teamets tidstyp", value: type, onChange: setType, options: [{ value: "", label: "Alla tidstyper" }, ...typeOptions.map((item) => ({ value: item.id, label: `${item.name}${item.active ? "" : " (avstängd)"}` }))] }] : []),
        { key: "period", label: "Teamets period", value: periodChoice, onChange: choosePeriod, testId: "team-time-period", options: [{ value: "", label: "Senaste 90 dagarna" }, ...TEAM_MONTHS.map((item) => ({ value: item.value, label: item.label })), { value: "custom", label: "Egna datum" }] },
      ]}
      sort={{ value: sort, options: timeSortOptions(["newest", "oldest", "longest", "person"]), onChange: setSort }}
      view={{ value: view, onChange: setView, views: TIME_LIST_VIEWS }} />
    {periodChoice === "custom" ? <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:max-w-xl" data-testid="team-time-dates">
      <label className="text-xs font-medium text-muted-foreground">Från<Input aria-label="Teamets tid från" className="mt-1" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label className="text-xs font-medium text-muted-foreground">Till<Input aria-label="Teamets tid till" className="mt-1" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
    </div> : null}
    <p className="mt-3 text-xs text-muted-foreground" role="status">Teamet: {entryCount(listed.length)} · totalt <span className="font-medium text-foreground">{minutes(listedSeconds)}</span>{team.from && !from ? ` · från ${team.from} (välj en period för äldre tid)` : ""}</p>
    {person ? null : <PersonTotals rows={listed} personName={personName} onChoose={(userId) => { setPerson(userId); setLimit(TIME_PAGE); }} />}
    {view === "calendar" ? <TimeCalendar testId="team-time-calendar" rows={shownRows} mode={calendarMode} onMode={setCalendarMode} anchor={calendarAnchor} onAnchor={setCalendarAnchor} onOpen={editable ? onEdit : null} locked={lockedReason} person={(entry) => personInitials(personName(entry.userId))} href={previewHref} />
      : !shownRows.length ? <p className="mt-2 border-t pt-4 text-sm text-muted-foreground">Inga tidposter matchar filtren.</p>
      : view === "cards" ? <div className="mt-2"><TimeEntryCards testId="team-time-entry" rows={shownRows.slice(0, limit)} parts={teamParts} /></div>
      : <div className="mt-2"><TimeEntryRows label="Teamets rapporterade tid" testId="team-time-entry" rows={shownRows.slice(0, limit)} parts={teamParts} /></div>}
    {view !== "calendar" && shownRows.length ? <ShowMore always shown={Math.min(limit, shownRows.length)} total={shownRows.length} onMore={() => setLimit((value) => value + TIME_PAGE)} label="Visa fler tidposter" noun="tidposter" testId="team-time-more" /> : null}
  </ListPanel>;
}

function ReasonField({ required, value, onChange }: { required: boolean; value: string; onChange: (value: string) => void }) {
  return <label className="field-label block space-y-2 text-xs font-medium">Kommentar till korrigering{required ? " (krävs)" : " (valfritt)"}
    <textarea className="form-textarea min-h-20" value={value} onChange={(event) => onChange(event.target.value)} maxLength={TIME_CORRECTION_REASON_MAX} required={required} placeholder="Till exempel: flyttad från fel arbetsorder" />
    {required ? <span className="block font-normal text-muted-foreground">Krävs när du ändrar någon annans tid eller tid på en färdigställd uppgift.</span> : null}
  </label>;
}

/** Ta bort tidpost, or several marked: one comment, kept in the history of each. */
function DeleteTimeEntry({ entries, reasonRequired, busy, error, onCancel, onConfirm }: { entries: ReportRow[]; reasonRequired: boolean; busy: boolean; error: string; onCancel: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); onConfirm(reason); }}>
    {entries.length === 1 ? entries.map((entry) => <p key={entry.id} className="text-sm">Vill du ta bort <span className="font-semibold">{minutes(entry.durationSec)}</span> på <span className="font-semibold">{entry.taskTitle}</span> ({dateTime(entry.startedAt)})? Borttagningen sparas i historiken.</p>)
      : <div className="text-sm"><p>Vill du ta bort {entries.length} tidposter, totalt <span className="font-semibold">{minutes(entries.reduce((sum, entry) => sum + entry.durationSec, 0))}</span>? Borttagningen sparas i historiken{reasonRequired ? ", och kommentaren gäller alla" : ""}.</p>
        <ul className="mt-2 max-h-48 list-disc space-y-1 overflow-y-auto pl-4 [overflow-wrap:anywhere]">{markedNames(entries.map(entryName)).map((line, index) => <li key={index}>{line}</li>)}</ul></div>}
    <ReasonField required={reasonRequired} value={reason} onChange={setReason} />
    {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onCancel}>Avbryt</Button><Button type="submit" variant="destructive" disabled={busy || (reasonRequired && !reason.trim())}><Trash2 />{entries.length === 1 ? "Ta bort tidpost" : "Ta bort tidposter"}</Button></div>
  </form>;
}

const actionLabel = { CREATED: "Registrerad", UPDATED: "Ändrad", DELETED: "Borttagen" };
function TimeEntryHistory({ entryId, loadHistory, open = false }: { entryId: string; loadHistory: (entryId: string) => Promise<TimeEntryEvent[]> | TimeEntryEvent[]; /** Unfolded from the start (the pane beside Teamet). */ open?: boolean }) {
  const [events, setEvents] = useState<TimeEntryEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { let active = true; void Promise.resolve(loadHistory(entryId)).then((items) => { if (active) setEvents(items); }).catch(() => { if (active) setFailed(true); }); return () => { active = false; }; }, [entryId, loadHistory]);
  const describe = (snapshot: TimeEntryEvent["next"]) => snapshot ? `${snapshot.taskTitle} · ${dateTime(snapshot.startedAt)} · ${minutes(snapshot.durationSec)}${snapshot.timeType ? ` · ${snapshot.timeType}` : ""}` : "";
  return <details open={open} className="rounded-xl border bg-muted/20 p-3" data-testid="time-entry-history"><summary className="cursor-pointer text-sm font-semibold">Historik</summary>
    {failed ? <p className="mt-2 text-xs text-destructive">Historiken kunde inte läsas in.</p> : !events ? <p className="mt-2 text-xs text-muted-foreground">Läser in…</p> : events.length ? <ol className="mt-3 space-y-2">{events.map((event) => <li key={event.id} className="text-xs">
      <p className="font-medium text-foreground">{actionLabel[event.action]}{event.action === "UPDATED" ? `: ${describe(event.previous)} → ${describe(event.next)}` : `: ${describe(event.next ?? event.previous)}`}</p>
      {event.reason ? <p className="mt-1">Kommentar: {event.reason}</p> : null}
      <p className="mt-1 text-muted-foreground">{event.actorName || "Okänd person"} · {dateTime(event.createdAt)}</p>
    </li>)}</ol> : <p className="mt-2 text-xs text-muted-foreground">Ingen historik för posten ännu.</p>}
  </details>;
}

/** The quick choices of Rapportera tid, in hours: short stints first, then the working days (2026-10-12). */
export const QUICK_DURATIONS = [0.25, 0.5, 1, 2, 4, 6, 7.5, 8] as const;
export const quickDurationLabel = (hours: number) => hours < 1 ? `${Math.round(hours * 60)} min` : `${String(hours).replace(".", ",")} h`;

// The form starts on the task the person last wrote time on, not on the first task of the whole company (2026-10-02).
/** Jobs with the same name in the same project are told apart by when they were last changed, then by a number (2026-10-18). */
function optionLabel(task: TimeTask, all: TimeTask[]) {
  const same = all.filter((item) => item.title === task.title && projectName(item) === projectName(task));
  if (same.length < 2) return timeSourceLabel(task);
  const date = task.updatedAt ? new Date(task.updatedAt).toLocaleDateString("sv-SE", { day: "numeric", month: "short" }) : "";
  const sameDate = same.filter((item) => item.updatedAt && new Date(item.updatedAt).toDateString() === new Date(task.updatedAt ?? 0).toDateString());
  return `${timeSourceLabel(task)} · ${[date, sameDate.length > 1 ? `nr ${same.indexOf(task) + 1}` : ""].filter(Boolean).join(" ") || `nr ${same.indexOf(task) + 1}`}`;
}
function TimeEntryForm({ onCancel, tasks, timeTypes = NO_TYPES, workdayStartMinutes = DEFAULT_WORKDAY.startMinutes, entry, preferredTaskId, initialDay, ownerName, members, currentUserId, isAdmin, ownsEntry, busy, error, onSave, loadHistory, nativeBar, locked = "", onDelete }: {
  /** Why the entry cannot be changed (a finished job, an archived project): Spara and Ta bort say it instead of acting. */ locked?: string;
  /** A new entry on this Swedish day (yyyy-mm-dd), from an empty day of the calendar. */ initialDay?: string;
  /** Avbryt in the shared actions row (Redigera tid as a view: Avbryt + Spara tid in the bottom bar, 2026-10-10). */ onCancel?: () => void;
  /** Level 1 on a phone: Ta bort tidpost inside the entry's own screen, after the shared confirm card. */ onDelete?: (reason: string) => Promise<unknown>; tasks: TimeTask[]; entry: ReportRow | null; /** The task a link came from ("Se tiden"), chosen when time can be written on it. */ preferredTaskId?: string; ownerName?: string; members?: { id: string; name: string }[]; currentUserId: string; isAdmin: boolean; ownsEntry: (userId: string) => boolean; busy: boolean; error: string; onSave: (input: TimeEntryInput, reason: string) => Promise<unknown>; loadHistory?: (entryId: string) => Promise<TimeEntryEvent[]> | TimeEntryEvent[];
  /** Nivå 1 på mobil: the form is a screen of its own with Avbryt and Spara in the top bar instead of Spara tid. */ nativeBar?: { title: string; onCancel: () => void };
  /** Tidstyper (2026-10-29): the company's list; empty (Local) hides the choice. */ timeTypes?: readonly TimeTypeView[];
  /** Företagets arbetsdag (2026-10-30): where a new entry on another day starts. */ workdayStartMinutes?: number }) {
  // Reporting for somebody else is office work: on a phone Medarbetare can be chosen with Visa mer (A2).
  const reduced = useNativeReduced();
  const now = new Date(); const before = new Date(now.getTime() - 60 * 60 * 1000);
  const selectable = (task: TimeTask) => !task.archived && (isAdmin || (task.status !== "COMPLETED" && task.status !== "CANCELLED"));
  const preferred = preferredTaskId ? tasks.find((task) => task.id === preferredTaskId && selectable(task)) : undefined;
  // A new entry starts on an open job (simulation 0.6.3: a finished one was chosen, where the person writes no time); an
  // administrator may still pick a finished one, and a link from a job ("Se tiden") keeps that job.
  // No job is preselected (2026-10-18): the person chooses actively, so time is not written on the wrong job. A link from a job keeps that job.
  const [taskId, setTaskId] = useState(entry?.taskId ?? preferred?.id ?? "");
  const [userId, setUserId] = useState(entry?.userId ?? currentUserId);
  // Today from the calendar is the same as a new entry: the last hour up to now.
  const dayDefault = !entry && initialDay && /^\d{4}-\d{2}-\d{2}$/.test(initialDay) && initialDay !== dateKey(now) ? initialDay : "";
  const [startedAt, setStartedAt] = useState(dayDefault ? otherDayInputs(dayDefault, workdayStartMinutes).start : localInput(entry ? new Date(entry.startedAt) : before));
  const [endedAt, setEndedAt] = useState(dayDefault ? otherDayInputs(dayDefault, workdayStartMinutes).end : localInput(entry?.endedAt ? new Date(entry.endedAt) : now));
  // Tid i efterhand räknas bakåt (2026-10-29): a new entry ends now and a length moves its start, until the person sets
  // the end (then the end stays) or the start (then the start stays). A changed entry keeps its end. Another day from the
  // calendar has no "now": it starts at the company's workday start (2026-10-30) and a length counts from there.
  const [anchor, setAnchor] = useState<RangeAnchor>(entry ? "end" : dayDefault ? "start" : "now");
  const choosableTypes = selectableTimeTypes(timeTypes, entry?.timeTypeId);
  const [timeTypeId, setTimeTypeId] = useState(() => timeTypes.length ? resolveTimeType(timeTypes, entry?.timeTypeId)?.id ?? "" : "");
  const [note, setNote] = useState(entry?.note ?? "");
  const [reason, setReason] = useState("");
  // Sök (kundresa 2026-11-07, M32: 314 choices in one long list): a long list gets a search line that narrows it; the chosen one stays.
  const [taskQuery, setTaskQuery] = useState("");
  // The app too (mobilresan 2026-11-18): the same search line above the phone's picker, so the picker holds only the matches.
  const searchable = tasks.length > 15;
  const query = taskQuery.trim().toLocaleLowerCase("sv");
  const shownTasks = !searchable || !query ? tasks : tasks.filter((task) => task.id === taskId || `${optionLabel(task, tasks)} ${projectName(task)}`.toLocaleLowerCase("sv").includes(query));
  const projects = [...new Set(shownTasks.map(projectName))];
  // Mina jobb first (användartest 2026-10-31, F4): the person's own open work orders, also under their project below.
  const mineChoices = entry ? [] : groupTimeChoices(shownTasks.filter((task) => task.mine && selectable(task))).mine;
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const reasonRequired = timeCorrectionRequiresReason({ actorIsAdmin: isAdmin, actorOwnsEntry: ownsEntry(entry?.userId ?? userId), source: entry ? taskState(byId.get(entry.taskId)) : undefined, target: taskState(byId.get(taskId)) });
  // The inputs show Swedish time and are read back as Swedish time whatever the browser's zone. A saved instant is kept
  // while its field is unchanged (the repeated October hour), and a clock time that never happens is refused (2026-10-21).
  const startInstant = fromSwedishDateTimeInputKeeping(startedAt, entry?.startedAt); const endInstant = fromSwedishDateTimeInputKeeping(endedAt, entry?.endedAt);
  // Time is what has been worked; the server allows a few minutes of clock difference (as here).
  const timeProblem = !startInstant || !endInstant ? (startedAt && endedAt ? NONEXISTENT_TIME_ERROR : "Ange start och slut.") : anchor !== "now" && endInstant.getTime() > now.getTime() + 5 * 60_000 ? "Sluttiden ligger i framtiden. Skriv tid som redan är arbetad." : "";
  const saveReason = locked || (!taskId ? "Välj arbetsorder eller projekt först." : timeProblem ? timeProblem : reasonRequired && !reason.trim() ? (entry ? "Skriv en kommentar till ändringen först." : byId.get(taskId)?.status === "COMPLETED" ? "Det här är färdigställt. Skriv en kommentar först." : "Skriv en kommentar till korrigeringen först.") : "");
  const deleteReasonRequired = entry ? timeCorrectionRequiresReason({ actorIsAdmin: isAdmin, actorOwnsEntry: ownsEntry(entry.userId), source: taskState(byId.get(entry.taskId)) }) : false;
  const [confirm, confirmElement] = useConfirm();
  const removeEntry = async () => {
    if (!entry || !onDelete) return;
    if (locked) { announce(locked, true); return; }
    if (deleteReasonRequired && !reason.trim()) { announce("Skriv en kommentar till korrigeringen först. Den sparas med borttagningen.", true); return; }
    if (await confirm({ title: "Ta bort tidposten?", message: `${minutes(entry.durationSec)} på ${entry.taskTitle} (${dateTime(entry.startedAt)}). Borttagningen sparas i historiken.`, confirmLabel: "Ta bort", tone: "danger" })) await onDelete(reason);
  };
  const chosenTask = byId.get(taskId);
  const formRef = useRef<HTMLFormElement>(null);
  // Level 1 (2026-10-13): Avbryt, the top bar's Bakåt and the phone's own Bakåt ask when something is changed.
  const [initial] = useState(() => JSON.stringify([taskId, userId, startedAt, endedAt, note, reason, timeTypeId]));
  const dirty = JSON.stringify([taskId, userId, startedAt, endedAt, note, reason, timeTypeId]) !== initial;
  const releaseBack = useUnsavedGuard(Boolean(nativeBar) && dirty && !busy, confirm, undefined, { browserBack: true });
  const cancelScreen = nativeBar ? () => void (async () => {
    if (dirty && !(await confirm(DISCARD_QUESTION))) return;
    leaveWithoutAsking();
    nativeBar.onCancel();
  })() : undefined;
  // Spara in the top bar says why it cannot save yet, as the page's button does (2026-10-08).
  useNativeTopBar(nativeBar && cancelScreen ? { title: nativeBar.title, cancel: { onClick: cancelScreen }, save: { busy, disabled: Boolean(saveReason), onClick: () => { if (saveReason) announce(saveReason, true); else formRef.current?.requestSubmit(); } } } : null);
  const currentHours = startInstant && endInstant ? (endInstant.getTime() - startInstant.getTime()) / 3_600_000 : null;
  const setQuickDuration = (hours: number) => {
    const range = rangeForLength({ start: fromSwedishDateTimeInput(startedAt), end: fromSwedishDateTimeInput(endedAt), hours, anchor, now: new Date() });
    if (!range) return;
    setStartedAt(localInput(range.start)); setEndedAt(localInput(range.end));
  };
  const quickHint = anchor === "now" ? "Räknas bakåt från nu. Du kan alltid ändra start och slut." : anchor === "end" ? "Räknas bakåt från sluttiden." : "Räknas framåt från starttiden.";
  return <form ref={formRef} className="space-y-4 @container" onSubmit={(event) => {
    event.preventDefault();
    if (!startInstant || !endInstant) return;
    // Untouched, a new entry is "the last hours up to now" at the moment it is saved.
    const { start, end } = !entry ? rangeAtSave({ start: startInstant, end: endInstant, anchor, now: new Date() }) : { start: startInstant, end: endInstant };
    if (entry && !entry.endedAt) announce("Tidtagningen är stoppad av ändringen.");
    // Spara closes the screen itself: off the browser-back entry first, then save.
    void releaseBack().then(() => onSave({ id: entry?.id, taskId, ...(members && userId !== currentUserId ? { userId } : {}), startedAt: start.toISOString(), endedAt: end.toISOString(), note, ...(timeTypes.length && timeTypeId ? { timeTypeId } : {}) }, reason));
  }}>
    {entry && !entry.endedAt ? <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950" data-testid="time-running-notice">Tidtagningen pågår. Sparar du med en sluttid stoppas klockan; vill du bara byta uppgift eller anteckning, {nativeBar ? "tryck Avbryt" : "stäng rutan"} och använd Pausa eller Starta på uppgiften.</p> : null}
    {ownerName ? <p className="rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-sm">Du korrigerar tid som tillhör <span className="font-semibold">{ownerName}</span>.</p> : null}
    {/* Level 1 is the field app: Medarbetare is read only (reporting for somebody else is done at level 2, 2026-10-12;
        on a phone with Visa mer, A2). */}
    <ShowMoreMarker when={Boolean(members && members.length > 1 && nativeBar)} />
    {members && members.length > 1 && nativeBar && reduced ? <label className="field-label block space-y-2 text-xs font-medium">Medarbetare
      <Input readOnly aria-readonly="true" tabIndex={-1} value={`${members.find((member) => member.id === userId)?.name ?? ""}${userId === currentUserId ? " (du)" : ""}`} data-testid="time-member-readonly" />
    </label> : members && members.length > 1 ? <label className="field-label block space-y-2 text-xs font-medium">Medarbetare
      <select className="form-select" value={userId} onChange={(event) => setUserId(event.target.value)}>{members.map((member) => <option key={member.id} value={member.id}>{member.name}{member.id === currentUserId ? " (du)" : ""}</option>)}</select>
    </label> : null}
    {locked && nativeBar ? <DisabledReason id="time-locked-reason" reason={locked} /> : null}
    <label className="field-label block space-y-2 text-xs font-medium">Arbetsorder eller projekt
      {/* Level 1 on a phone: the whole name is shown (it may wrap) and a tap opens the phone's own list. */}
      {/* Wrapped so the shared "label > input ~ span" rule does not turn the picker below into a block. */}
      {nativeBar && searchable ? <div><Input type="search" value={taskQuery} onChange={(event) => setTaskQuery(event.target.value)} placeholder="Sök arbetsorder eller projekt" aria-label="Sök arbetsorder eller projekt" data-testid="time-task-search" className="native-search-field border-0 font-normal" /></div> : null}
      {nativeBar ? <span className="native-picker-field font-normal" data-testid="time-task-picker">
        <span className="min-w-0 flex-1 text-[0.9375rem] [overflow-wrap:anywhere]">{chosenTask ? <>{chosenTask.title}<span className="block text-xs text-muted-foreground">{projectName(chosenTask)}</span></> : "Välj uppgift"}</span>
        <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <select aria-label="Arbetsorder eller projekt" value={taskId} onChange={(event) => setTaskId(event.target.value)} required>
          {taskId ? null : <option value="" disabled>{query && !shownTasks.length ? "Inga träffar" : "Välj arbetsorder eller projekt"}</option>}
          {mineChoices.length ? <optgroup label="Mina arbetsordrar">{mineChoices.map((task) => <option key={`mine-${task.id}`} value={task.id}>{optionLabel(task, tasks)}</option>)}</optgroup> : null}{projects.map((project) => <optgroup key={project} label={project}>{shownTasks.filter((task) => projectName(task) === project).map((task) => <option key={task.id} value={task.id} disabled={!selectable(task) && task.id !== entry?.taskId}>{optionLabel(task, tasks)}{task.workOrder ? ` → tid på ${task.workOrder.title || "arbetsordern"}` : ""}{task.status === "COMPLETED" ? " (färdigställd)" : ""}{task.archived ? " (arkiverat projekt)" : ""}</option>)}</optgroup>)}
        </select>
      </span> : <>{searchable ? <Input type="search" value={taskQuery} onChange={(event) => setTaskQuery(event.target.value)} placeholder="Sök arbetsorder eller projekt" aria-label="Sök arbetsorder eller projekt" data-testid="time-task-search" /> : null}<select className="form-select" aria-label="Arbetsorder eller projekt" value={taskId} onChange={(event) => setTaskId(event.target.value)} required>
        {taskId ? null : <option value="" disabled>{query && !shownTasks.length ? "Inga träffar" : "Välj arbetsorder eller projekt"}</option>}
        {mineChoices.length ? <optgroup label="Mina arbetsordrar">{mineChoices.map((task) => <option key={`mine-${task.id}`} value={task.id}>{optionLabel(task, tasks)}</option>)}</optgroup> : null}{projects.map((project) => <optgroup key={project} label={project}>{shownTasks.filter((task) => projectName(task) === project).map((task) => <option key={task.id} value={task.id} disabled={!selectable(task) && task.id !== entry?.taskId}>{optionLabel(task, tasks)}{task.workOrder ? ` → tid på ${task.workOrder.title || "arbetsordern"}` : ""}{task.status === "COMPLETED" ? " (färdigställd)" : ""}{task.archived ? " (arkiverat projekt)" : ""}</option>)}</optgroup>)}
      </select></>}
      {byId.get(taskId)?.workOrder ? <span className="block font-normal text-muted-foreground" data-testid="time-on-work-order">Uppgiften hör till arbetsorder {byId.get(taskId)!.workOrder!.title || "(utan rubrik)"}; tiden sparas där.</span> : null}
    </label>
    <div className="grid gap-4 @md:grid-cols-2">
      <label className="field-label block space-y-2 text-xs font-medium">Start<Input type="datetime-local" value={startedAt} onChange={(event) => { setStartedAt(event.target.value); setAnchor("start"); }} required data-testid="time-start" /></label>
      <label className="field-label block space-y-2 text-xs font-medium">Slut<Input type="datetime-local" value={endedAt} onChange={(event) => { setEndedAt(event.target.value); setAnchor("end"); }} required data-testid="time-end" /></label>
    </div>
    {/* 15 min, 30 min, 1 h and 2 h beside the working days (2026-10-12); 44 px and two rows on a phone at level 1. */}
    <fieldset><legend className="field-label text-xs font-medium">Snabbval</legend><div className="mt-2 flex flex-wrap gap-2" data-testid="time-quick-durations">{QUICK_DURATIONS.map((hours) => { const active = currentHours === hours; return <Button key={hours} type="button" variant={active ? "default" : "outline"} size="sm" className={nativeBar ? "h-11 min-w-16 px-3 text-sm" : undefined} aria-pressed={active} onClick={() => setQuickDuration(hours)}>{quickDurationLabel(hours)}</Button>; })}</div><p className="mt-2 text-xs text-muted-foreground" data-testid="time-quick-hint">{quickHint}</p></fieldset>
    {/* Tidstyp (2026-10-29): the company's own list; the standard type is chosen from the start. */}
    {choosableTypes.length ? <label className="field-label block space-y-2 text-xs font-medium">Tidstyp
      <select className="form-select" aria-label="Tidstyp" value={timeTypeId} onChange={(event) => setTimeTypeId(event.target.value)} data-testid="time-type">
        {choosableTypes.map((type) => <option key={type.id} value={type.id}>{type.name}{type.active ? "" : " (avstängd)"}</option>)}
      </select>
    </label> : null}
    <label className="field-label block space-y-2 text-xs font-medium">Anteckning<textarea className="form-textarea min-h-24" value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} /></label>
    {reasonRequired || entry ? <ReasonField required={reasonRequired} value={reason} onChange={setReason} /> : null}
    {entry && loadHistory ? <TimeEntryHistory entryId={entry.id} loadHistory={loadHistory} /> : null}
    {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    {/* Why Spara tid cannot be used yet, as text and as a toast when it is pressed (2026-10-08). */}
    <div className="flex flex-col items-end gap-1">{nativeBar ? null : <DialogActions cancel={onCancel ? { onClick: onCancel } : null} primary={{ label: "Spara tid", icon: <Save />, type: "submit", busy, disabledReason: saveReason, describedBy: saveReason ? "time-save-reason" : undefined }} />}<DisabledReason id="time-save-reason" reason={saveReason} /></div>
    {entry && onDelete ? <Button type="button" variant="destructive" className="w-full" disabled={busy} disabledReason={locked}
      onClick={() => void removeEntry()} data-testid="time-entry-delete"><Trash2 />Ta bort tidpost</Button> : null}
    {confirmElement}
  </form>;
}

/**
 * Arbetstid at level 1 on a phone (2026-10-10: the phone's own lists): your hours per week, the organisation's standard and
 * the company's workday (for those who may change them) and the history as rows, with Avbryt/Spara in the top bar – one Spara for
 * all of it (Spara-regeln, 2026-12-02). The same rules and calls as the form on the computer.
 */
function NativeWorkSchedule({ schedule, busy, error, onSave, onClose, timeTypes, onTypesChanged, workday }: { schedule: TimeSchedule; busy: boolean; error: string; /** Tidstyper (Cloud and the demo). */ timeTypes: boolean; onTypesChanged: () => void;
  onSave: (parts: ScheduleParts) => Promise<boolean>; onClose: () => void; /** Arbetstid (2026-10-30, Cloud and the demo): the workday and Ingen fast arbetstid. */ workday?: Workday }) {
  const draft = useScheduleDraft(schedule, workday);
  const { organizationHours, setOrganizationHours, memberHours, setMemberHours, noFixedHours, setNoFixedHours } = draft;
  const hoursText = (value: number | null) => value === null ? "standard" : `${String(value / 60).replace(".", ",")} h/vecka`;
  const save = async () => { if (draft.problem) { announce(draft.problem, true); return; } if (await onSave(draft.parts())) onClose(); };
  useNativeTopBar({ title: TIME_SCREEN_TITLE.schedule, cancel: { onClick: onClose }, save: { busy, onClick: () => void save() } });
  const field = (label: string, value: string, onChange: (value: string) => void, placeholder?: string, testId?: string) => <div role="listitem" className="native-row" data-plain>
    <label className="block w-full py-1 text-[0.8125rem] text-muted-foreground">{label}
      <Input type="text" inputMode="decimal" className="mt-1.5" value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} data-testid={testId} /></label>
  </div>;
  return <NativePage testId="native-work-schedule">
    <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <ListGroup title="Din arbetstid" footer={`Lämna fältet tomt för att använda företagets standard (${hoursText(schedule.organizationWeeklyWorkMinutes)}).`}>
        {field("Timmar per vecka", memberHours, setMemberHours, String(schedule.organizationWeeklyWorkMinutes / 60), "native-schedule-member")}
        {workday ? <div role="listitem" className="native-row" data-plain><NoFixedHoursField checked={noFixedHours} onChange={setNoFixedHours} /></div> : null}
      </ListGroup>
    </form>
    {schedule.canEditOrganization ? <>
      <ListGroup title="Företagets standard" footer="Standarden gäller alla medarbetare som inte har ett eget undantag.">
        {field("Timmar per vecka", organizationHours, setOrganizationHours, undefined, "native-schedule-organization")}
      </ListGroup>
      {draft.showsWorkday ? <div className="px-4 pt-2"><WorkdayFields start={draft.workStart} end={draft.workEnd} problem={draft.workdayProblem} onStart={draft.setWorkStart} onEnd={draft.setWorkEnd} /></div> : null}
    </> : null}
    {error ? <p className="px-4 pt-2 text-sm text-destructive" role="alert">{error}</p> : null}
    <ListGroup title="Historik">
      {schedule.events.length ? schedule.events.map((event) => <ListRow key={event.id} twoLines title={`${event.scope === "ORGANIZATION" ? "Företagets standard" : "Personligt undantag"}: ${hoursText(event.previousMinutes)} → ${hoursText(event.nextMinutes)}`}
        subtitle={`${event.actorName || "Okänd person"} · ${dateTime(event.createdAt)}`} />) : <ListEmpty>Inga ändringar är sparade ännu.</ListEmpty>}
    </ListGroup>
    {timeTypes ? <div className="px-4 pt-4"><TimeTypesSection onChanged={onTypesChanged} /></div> : null}
  </NativePage>;
}

/**
 * Arbetstid on the computer and the tablet: one form with ONE Spara (Spara-regeln, 2026-12-02; it had Spara standard, Spara
 * arbetsdag and Spara min arbetstid). Spara sends the person's own hours, and the organisation's standard and the company's workday
 * when they were changed; Avbryt and every other way out ask "Kasta ändringarna?" (the page's DialogPage).
 */
function WorkScheduleForm({ schedule, busy, error, onCancel, onSave, workday }: { schedule: TimeSchedule; busy: boolean; error: string; onCancel: () => void; onSave: (parts: ScheduleParts) => Promise<void>;
  /** Arbetstid (2026-10-30, Cloud and the demo): the workday and Ingen fast arbetstid. */ workday?: Workday }) {
  const draft = useScheduleDraft(schedule, workday);
  const { organizationHours, setOrganizationHours, memberHours, setMemberHours, noFixedHours, setNoFixedHours } = draft;
  const formatHours = (value: number | null) => value === null ? "använder standard" : `${String(value / 60).replace(".", ",")} h/vecka`;
  return <form className="space-y-5" noValidate onSubmit={(event) => { event.preventDefault(); if (draft.problem) return; void onSave(draft.parts()); }}>
    <div className="rounded-xl border bg-muted/30 p-4"><p className="text-sm font-semibold">Din arbetstid</p><p className="mt-1 text-xs text-muted-foreground">Lämna fältet tomt för att använda företagets standard.</p><label className="mt-3 block text-xs font-medium text-muted-foreground">Timmar per vecka<Input type="text" inputMode="decimal" value={memberHours} onChange={(event) => setMemberHours(event.target.value)} placeholder={`${schedule.organizationWeeklyWorkMinutes / 60}`} /></label>
      {workday ? <NoFixedHoursField checked={noFixedHours} onChange={setNoFixedHours} /> : null}</div>
    {schedule.canEditOrganization && <div className="rounded-xl border bg-muted/30 p-4"><p className="text-sm font-semibold">Företagets standard</p><p className="mt-1 text-xs text-muted-foreground">Standarden gäller alla medarbetare som inte har ett eget undantag.</p><div className="mt-3 flex flex-wrap items-end gap-2"><label className="flex-1 text-xs font-medium text-muted-foreground">Timmar per vecka<Input type="text" inputMode="decimal" value={organizationHours} onChange={(event) => setOrganizationHours(event.target.value)} /></label></div></div>}
    {draft.showsWorkday ? <WorkdayFields start={draft.workStart} end={draft.workEnd} problem={draft.workdayProblem} onStart={draft.setWorkStart} onEnd={draft.setWorkEnd} /> : null}
    <section className="rounded-xl border bg-muted/20 p-4" aria-labelledby="schedule-history-heading"><h3 id="schedule-history-heading" className="text-sm font-semibold">Historik</h3><p className="mt-1 text-xs text-muted-foreground">De senaste ändringarna av standarden och ditt eget undantag.</p>{schedule.events.length ? <ol className="mt-3 space-y-2">{schedule.events.map((event) => <li key={event.id} className="text-xs"><p className="font-medium text-foreground">{event.scope === "ORGANIZATION" ? "Företagets standard" : "Personligt undantag"}: {formatHours(event.previousMinutes)} → {formatHours(event.nextMinutes)}</p><p className="mt-1 text-muted-foreground">{event.actorName || "Okänd person"} · {dateTime(event.createdAt)}</p></li>)}</ol> : <p className="mt-3 text-xs text-muted-foreground">Inga ändringar är sparade ännu.</p>}</section>
    {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    {/* On the page the row moves to the standard top (Avbryt, then the main action), as on every form page. */}
    <DialogActions cancel={{ onClick: onCancel }} primary={{ label: "Spara", icon: <Save />, type: "submit", busy, disabledReason: draft.problem, testId: "schedule-save" }} />
  </form>;
}
