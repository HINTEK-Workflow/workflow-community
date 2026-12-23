"use client";

import { useMemo, useState } from "react";
import { CalendarCheck, CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { Input } from "@/components/ui/input";
import { DialogActions, Field, Modal } from "@/features/kfid/ui";
import { JOB_EVERY_MINUTES } from "@/lib/schedule/labels";
import {
  COMMON_TIMES, dayText, DEFAULT_RHYTHM, EVERY_DAYS_MAX, EVERY_DAYS_MIN, everyDaysText, isEveryDays, isTaken, nextFreeSlot, nextRhythmDay, quickDays, rhythmFrom, rhythmProblem, rhythmText,
  scheduleSentence, scheduleTimeProblem, spreadQueue, WEEKDAY_SHORT, type Rhythm,
} from "@/lib/schedule/rhythm";
import { groupNameProblem } from "@/lib/schedule/groups";
import { addSwedishDays, fromSwedishDateTimeInput, startOfSwedishDay, swedishDayKey, swedishParts, toSwedishDateTimeInput } from "@/lib/swedish-time";
import { cn } from "@/lib/utils";

/**
 * Schemalägg (2026-11-11): the shared small dialog for choosing a day and a clock time in Swedish time – for a post, a
 * page and Ändra tid. Pressing its button is the admin's own approval of what is shown; `check` asks for the same read-through
 * tick as Publicera before it can be pressed.
 *
 * Day and time made easy (2026-11-12): Idag, Imorgon and the next days as chips, the common times as chips, any day and time
 * typed, the choice in words ("Publiceras onsdag 12 november kl. 08:00"), a time that has passed refused, and – for a post – the
 * company's rhythm's next free time suggested (`plan`), with a note when another post already has that slot.
 */
export const scheduleDefault = (now = new Date()) => {
  // Tomorrow at 08:00, the series' default time; a chosen time is published within five minutes after it.
  const tomorrow = addSwedishDays(startOfSwedishDay(now), 1);
  const parts = swedishParts(tomorrow);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}T08:00`;
};

/** The company's rhythm and the times other posts already have (ISO), for the suggestion and the note. */
export type SchedulePlan = { rhythm: Rhythm; taken: readonly string[] };

export function ScheduleDialog({ open, title, text, initial, confirmLabel = "Schemalägg", check, busy = false, error, plan, onCancel, onConfirm, testId = "schedule-dialog" }: {
  open: boolean; title: string; text: string; initial?: string | null; confirmLabel?: string;
  /** A tick the person must make before the button can be pressed (what is approved). */
  check?: string;
  busy?: boolean; error?: string | null;
  /** A post's rhythm and the other posts' times: the suggestion and the note about a taken slot. */
  plan?: SchedulePlan | null;
  onCancel: () => void; onConfirm: (at: string) => void; testId?: string;
}) {
  return <Modal open={open} onOpenChange={(next) => { if (!next) onCancel(); }} title={title} size="compact" nativeScreen>
    {open ? <ScheduleForm key={initial ?? "new"} text={text} initial={initial ?? null} confirmLabel={confirmLabel} check={check} busy={busy} error={error} plan={plan ?? null} onCancel={onCancel} onConfirm={onConfirm} testId={testId} /> : null}
  </Modal>;
}

function ScheduleForm({ text, initial, confirmLabel, check, busy, error, plan, onCancel, onConfirm, testId }: {
  text: string; initial: string | null; confirmLabel: string; check?: string; busy: boolean; error?: string | null; plan: SchedulePlan | null; onCancel: () => void; onConfirm: (at: string) => void; testId: string;
}) {
  // The moment the dialog opened: the chips, the suggestion and the check are read from it.
  const [now] = useState(() => new Date());
  const taken = useMemo(() => (plan?.taken ?? []).map((value) => new Date(value)), [plan]);
  const suggestion = useMemo(() => (plan ? nextFreeSlot(plan.rhythm, taken, now) : null), [plan, taken, now]);
  const start = initial ?? (suggestion ? toSwedishDateTimeInput(suggestion) : scheduleDefault(now));
  const [day, setDay] = useState(start.slice(0, 10));
  const [time, setTime] = useState(start.slice(11, 16));
  const [checked, setChecked] = useState(false);
  const days = useMemo(() => quickDays(now, 7), [now]);
  const at = day && time ? `${day}T${time}` : "";
  const problem = scheduleTimeProblem(at, now);
  const chosen = problem ? null : fromSwedishDateTimeInput(at);
  const clash = chosen && plan && isTaken(chosen, taken);
  const reason = problem ?? (check && !checked ? "Kryssa i rutan först." : null);
  const suggested = suggestion ? toSwedishDateTimeInput(suggestion) : null;
  const chip = (pressed: boolean) => cn("min-w-14", pressed && "font-semibold");
  return <form className="space-y-4" data-testid={testId} onSubmit={(event) => { event.preventDefault(); if (!reason && !busy) onConfirm(at); }}>
    <p className="text-sm text-muted-foreground">{text}</p>
    {plan && suggestion && suggested ? <div className="flex flex-wrap items-center gap-2 text-sm" data-testid={`${testId}-suggestion`}>
      <span className="text-muted-foreground">Nästa lediga tid i rytmen ({rhythmText(plan.rhythm)}):</span>
      <Button type="button" size="sm" variant={at === suggested ? "secondary" : "outline"} aria-pressed={at === suggested} className={chip(at === suggested)}
        onClick={() => { setDay(suggested.slice(0, 10)); setTime(suggested.slice(11, 16)); }} data-testid={`${testId}-suggest`}><CalendarCheck />{scheduleSentence(suggestion, now).replace(/^Publiceras /, "")}</Button>
    </div> : null}
    <div className="field-stack">
      <label htmlFor={`${testId}-day`} className="text-xs font-medium">Dag</label>
      <div role="group" aria-label="Snabbval av dag" className="flex flex-wrap gap-1.5" data-testid={`${testId}-days`}>
        {days.map((entry) => <Button key={entry.day} type="button" size="sm" variant={day === entry.day ? "secondary" : "outline"} aria-pressed={day === entry.day} className={chip(day === entry.day)}
          onClick={() => setDay(entry.day)} data-testid={`${testId}-day-${entry.day}`}>{entry.label}</Button>)}
      </div>
      <Input id={`${testId}-day`} type="date" value={day} min={days[0]?.day} onChange={(event) => setDay(event.target.value)} className="max-w-48" data-testid={`${testId}-day-input`} />
    </div>
    <div className="field-stack">
      <label htmlFor={`${testId}-time`} className="text-xs font-medium">Klockslag</label>
      <div role="group" aria-label="Vanliga klockslag" className="flex flex-wrap gap-1.5" data-testid={`${testId}-times`}>
        {COMMON_TIMES.map((value) => <Button key={value} type="button" size="sm" variant={time === value ? "secondary" : "outline"} aria-pressed={time === value} className={chip(time === value)}
          onClick={() => setTime(value)} data-testid={`${testId}-time-${value.replace(":", "")}`}>{value}</Button>)}
      </div>
      <Input id={`${testId}-time`} type="time" value={time} step={JOB_EVERY_MINUTES * 60} onChange={(event) => setTime(event.target.value)} className="max-w-36" data-testid={`${testId}-at`} />
    </div>
    <div className="space-y-1" aria-live="polite">
      {chosen ? <p className="text-sm font-medium" data-testid={`${testId}-sentence`}>{scheduleSentence(chosen, now)}.</p>
        : <p className="text-sm text-destructive" data-testid={`${testId}-problem`}>{problem}</p>}
      <p className="text-xs text-muted-foreground">Svensk tid. Publiceras inom {JOB_EVERY_MINUTES} minuter efter vald tid.</p>
      {clash ? <p className="text-xs text-muted-foreground" data-testid={`${testId}-clash`}>Ett annat inlägg publiceras redan inom en timme från den tiden.</p> : null}
    </div>
    {check ? <CheckboxRow rowTestId={`${testId}-check`} checked={checked} onCheckedChange={(value) => setChecked(value === true)} label={check} /> : null}
    {error ? <p role="alert" className="text-sm text-destructive" data-testid={`${testId}-error`}>{error}</p> : null}
    <DialogActions cancel={{ onClick: onCancel }} primary={{ label: confirmLabel, type: "submit", icon: <CalendarClock />, busy, busyLabel: "Schemalägger…", disabledReason: reason, testId: `${testId}-confirm` }} />
  </form>;
}

/**
 * Rytm (Grupper, 2026-12-01): the weekdays and the clock time of a group, as buttons (any time typed too) – the same in
 * Schemalägg for ticked posts and in the group's Inställningar.
 */
export function RhythmFields({ value, onChange, testId, startField = true, defaultStartDay = null }: {
  value: Rhythm; onChange: (rhythm: Rhythm) => void; testId: string;
  /** Var N:e dag: the Från och med field (off where the dialog's Första dagen is the start). */
  startField?: boolean;
  /** The start an every-N:th-day rhythm gets when it has none: the group's first planned day ahead, else today. */
  defaultStartDay?: string | null;
}) {
  const [today] = useState(() => swedishDayKey(new Date()));
  const every = isEveryDays(value);
  // The weekdays chosen before Var N:e dag, back when Veckodagar is pressed again (an every-N:th-day rhythm stores all seven).
  const [weekdays, setWeekdays] = useState(() => (every ? DEFAULT_RHYTHM.weekdays : value.weekdays));
  const toggle = (day: number) => onChange({ ...value, weekdays: value.weekdays.includes(day) ? value.weekdays.filter((one) => one !== day) : [...value.weekdays, day].sort((left, right) => left - right) });
  const chooseMode = (next: "weekdays" | "every") => {
    if (next === "every" && !every) { setWeekdays(value.weekdays); onChange({ ...value, everyDays: 2, startDay: value.startDay ?? (defaultStartDay && defaultStartDay >= today ? defaultStartDay : today) }); }
    if (next === "weekdays" && every) onChange({ weekdays: weekdays.length ? weekdays : DEFAULT_RHYTHM.weekdays, time: value.time, everyDays: null, startDay: null });
  };
  const chip = (pressed: boolean) => cn("min-w-12", pressed && "font-semibold");
  return <>
    {/* Var N:e dag (2026-12-20): the weekdays, or every N:th day from a start day. */}
    <div className="field-stack"><span className="text-xs font-medium" id={`${testId}-mode-label`}>Hur ofta</span>
      <div role="radiogroup" aria-labelledby={`${testId}-mode-label`} className="flex flex-wrap gap-1.5" data-testid={`${testId}-mode`}>
        <Button type="button" size="sm" role="radio" aria-checked={!every} variant={!every ? "secondary" : "outline"} className={chip(!every)} onClick={() => chooseMode("weekdays")} data-testid={`${testId}-mode-weekdays`}>Veckodagar</Button>
        <Button type="button" size="sm" role="radio" aria-checked={every} variant={every ? "secondary" : "outline"} className={chip(every)} onClick={() => chooseMode("every")} data-testid={`${testId}-mode-every`}>Var N:e dag</Button>
      </div></div>
    {every ? <>
      <div className="field-stack"><label htmlFor={`${testId}-every`} className="text-xs font-medium">Dagar</label>
        {/* The quick choice in a row and any step under it, as Klockslag's times and its field. */}
        <div role="group" aria-label="Snabbval" className="flex flex-wrap gap-1.5">
          <Button type="button" size="sm" variant={value.everyDays === 2 ? "secondary" : "outline"} aria-pressed={value.everyDays === 2} className={chip(value.everyDays === 2)}
            onClick={() => onChange({ ...value, everyDays: 2 })} data-testid={`${testId}-every-2`}>Varannan dag</Button>
        </div>
        <select id={`${testId}-every`} className="form-select max-w-48" value={value.everyDays ?? 2} onChange={(event) => onChange({ ...value, everyDays: Number(event.target.value) })} data-testid={`${testId}-every`}>
          {Array.from({ length: EVERY_DAYS_MAX - EVERY_DAYS_MIN + 1 }, (_, index) => EVERY_DAYS_MIN + index).map((count) => <option key={count} value={count}>{capitalFirst(everyDaysText(count))}</option>)}
        </select></div>
      {startField ? <div className="field-stack"><label htmlFor={`${testId}-start`} className="text-xs font-medium">Från och med</label>
        <Input id={`${testId}-start`} type="date" value={value.startDay ?? ""} onChange={(event) => onChange({ ...value, startDay: event.target.value || null })} className="max-w-48" data-testid={`${testId}-start`} /></div> : null}
    </> : <div className="field-stack"><span className="text-xs font-medium" id={`${testId}-days-label`}>Dagar</span>
      <div role="group" aria-labelledby={`${testId}-days-label`} className="flex flex-wrap gap-1.5" data-testid={`${testId}-days`}>
        {WEEKDAY_SHORT.map((label, day) => <Button key={label} type="button" size="sm" variant={value.weekdays.includes(day) ? "secondary" : "outline"} aria-pressed={value.weekdays.includes(day)}
          className={chip(value.weekdays.includes(day))} onClick={() => toggle(day)} data-testid={`${testId}-day-${day}`}>{label}</Button>)}
      </div></div>}
    <div className="field-stack">
      <label htmlFor={`${testId}-time`} className="text-xs font-medium">Klockslag</label>
      <div role="group" aria-label="Vanliga klockslag" className="flex flex-wrap gap-1.5">
        {COMMON_TIMES.map((time) => <Button key={time} type="button" size="sm" variant={value.time === time ? "secondary" : "outline"} aria-pressed={value.time === time} className={chip(value.time === time)}
          onClick={() => onChange({ ...value, time })} data-testid={`${testId}-time-${time.replace(":", "")}`}>{time}</Button>)}
      </div>
      <Input id={`${testId}-time`} type="time" value={value.time} step={JOB_EVERY_MINUTES * 60} onChange={(event) => onChange({ ...value, time: event.target.value })} className="max-w-36" data-testid={`${testId}-time`} />
      <p className="text-xs text-muted-foreground">{rhythmProblem(value) ?? `Svensk tid: ${rhythmText(value)}.`}</p>
    </div>
  </>;
}

const capitalFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A group the ticked posts can join. */
export type GroupChoice = { id: string; name: string; weekdays: number[]; time: string; everyDays?: number | null; startDay?: string | null; postIds: readonly string[] };
/** What Schemalägg for ticked posts sends (lib/schedule/groups-server.ts, scheduleGroup). */
export type GroupSchedulePlan = {
  groupId: string | null; name: string | null; weekdays: number[]; time: string;
  /** Var N:e dag (2026-12-20): the step, and the start (the first day), or null for the weekdays. */
  everyDays: number | null; startDay: string | null;
  fromDay: string | null; items: { postId: string; at: string }[];
};

/**
 * Schemalägg with ticked posts (Inlägg, 2026-12-01): the same dialog as for one post, but first the group – a new one with a
 * required Namn, or an existing one – then the group's rhythm and the first day. The posts are spread over the rhythm's next free
 * times (never in another post's slot) and the list shows each post's time before the read-through tick and Schemalägg.
 */
export function GroupScheduleDialog({ open, ...rest }: { open: boolean } & GroupScheduleProps) {
  return <Modal open={open} onOpenChange={(next) => { if (!next) rest.onCancel(); }} title={rest.title ?? GROUP_WORDS[rest.variant ?? "post"].title} size="form" nativeScreen>
    {open ? <GroupScheduleForm {...rest} /> : null}
  </Modal>;
}

type GroupScheduleProps = {
  title?: string;
  /** The ticked posts in the list's order. */
  posts: readonly { id: string; title: string }[];
  groups: readonly GroupChoice[];
  /** The group chosen from the start (all ticked posts in one group, or Schemalägg on a group). */
  defaultGroupId: string | null;
  /** Only the given group, no choice (Schemalägg on a group's own card). */
  fixedGroup?: boolean;
  /** The rhythm a new group starts with. */
  rhythm: Rhythm;
  /** The other posts' planned times (ISO): the spread never uses their slots. */
  taken: readonly string[];
  busy?: boolean; error?: string | null;
  onCancel: () => void; onConfirm: (plan: GroupSchedulePlan) => void;
  testId?: string;
  /** Filmer (2026-12-20): the same dialog for ticked films, in the films' words (`posts` and `postId` are then the films). */
  variant?: "post" | "video";
};

const GROUP_WORDS = {
  post: { title: "Schemalägg inläggen", intro: "De markerade inläggen blir en grupp och publiceras ett i taget i gruppens rytm, precis som de ser ut nu. Ändrar du ett inlägg efteråt måste ändringen godkännas igen.",
    untitled: "Utan rubrik", gap: "Inget inlägg läggs inom en timme från ett annat.", check: "Jag har läst texterna och tittat på bilderna." },
  video: { title: "Schemalägg filmerna", intro: "De markerade filmerna blir en grupp och laddas upp till YouTube en i taget i gruppens rytm, precis som de ser ut nu. Ändrar du en film efteråt måste ändringen godkännas igen.",
    untitled: "Utan titel", gap: "Ingen film läggs inom en timme från en annan.", check: "Jag har läst titlarna och beskrivningarna och tittat på omslagsbilderna." },
} as const;

function GroupScheduleForm({ posts, groups, defaultGroupId, fixedGroup = false, rhythm, taken, busy = false, error, onCancel, onConfirm, testId = "group-schedule", variant = "post" }: GroupScheduleProps) {
  const words = GROUP_WORDS[variant];
  const [now] = useState(() => new Date());
  const initial = groups.find((group) => group.id === defaultGroupId) ?? null;
  const [mode, setMode] = useState<"new" | "existing">(initial ? "existing" : "new");
  const [groupId, setGroupId] = useState<string>(initial?.id ?? groups[0]?.id ?? "");
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const [plan, setPlan] = useState<Rhythm>(() => (initial ? rhythmFrom(initial) : rhythm));
  const days = useMemo(() => quickDays(now, 7), [now]);
  // Var N:e dag (2026-12-20): Första dagen is the start the days are counted from; a group's own start is kept by starting on
  // its next day in the same step (24, 26, 28 … stays 24, 26, 28 …).
  const firstDay = (group: Rhythm) => nextRhythmDay(group, days[0]?.day ?? swedishDayKey(now));
  const [fromDay, setFromDay] = useState(() => (initial ? firstDay(rhythmFrom(initial)) : days[0]?.day ?? ""));
  const effective = useMemo<Rhythm>(() => (isEveryDays(plan) ? { ...plan, startDay: fromDay || null } : plan), [plan, fromDay]);
  const [checked, setChecked] = useState(false);
  const chosen = mode === "existing" ? groups.find((group) => group.id === groupId) ?? null : null;
  const choose = (id: string) => { setGroupId(id); const group = groups.find((one) => one.id === id); if (group) { setPlan(rhythmFrom(group)); setFromDay(firstDay(rhythmFrom(group))); } };
  // The group's own posts keep their order first; the others follow in the list's order.
  const ordered = useMemo(() => {
    if (!chosen) return [...posts];
    const rank = new Map(chosen.postIds.map((id, index) => [id, index]));
    return [...posts].sort((left, right) => (rank.get(left.id) ?? Infinity) - (rank.get(right.id) ?? Infinity));
  }, [posts, chosen]);
  const takenDates = useMemo(() => taken.map((value) => new Date(value)), [taken]);
  const spread = useMemo(() => spreadQueue(ordered.map((post) => post.id), effective, { taken: takenDates, now, fromDay }), [ordered, effective, takenDates, now, fromDay]);
  const nameProblem = mode === "new" ? groupNameProblem(name) : null;
  const reason = (mode === "existing" && !chosen ? "Välj en grupp." : null) ?? nameProblem ?? ("error" in spread ? spread.error : null) ?? (!checked ? "Kryssa i rutan först." : null);
  const submit = () => {
    setTried(true);
    if (reason || "error" in spread) { if (nameProblem) document.getElementById(`${testId}-name`)?.focus(); return; }
    onConfirm({ groupId: chosen?.id ?? null, name: mode === "new" ? name.trim() : null, weekdays: plan.weekdays, time: plan.time, everyDays: effective.everyDays ?? null, startDay: effective.startDay ?? null, fromDay, items: spread.map((entry) => ({ postId: entry.postId, at: toSwedishDateTimeInput(entry.at) })) });
  };
  const chip = (pressed: boolean) => cn("min-w-14", pressed && "font-semibold");
  return <form className="space-y-4" noValidate data-testid={testId} onSubmit={(event) => { event.preventDefault(); if (!busy) submit(); }}>
    <p className="text-sm text-muted-foreground">{words.intro}</p>
    {fixedGroup && chosen ? <p className="text-sm font-medium" data-testid={`${testId}-group`}>Grupp: {chosen.name}</p> : <fieldset className="space-y-3">
      <legend className="text-xs font-medium">Grupp</legend>
      {groups.length ? <div role="radiogroup" aria-label="Grupp" className="flex flex-wrap gap-1.5">
        <Button type="button" size="sm" role="radio" aria-checked={mode === "new"} variant={mode === "new" ? "secondary" : "outline"} className={chip(mode === "new")} onClick={() => setMode("new")} data-testid={`${testId}-new`}>Ny grupp</Button>
        <Button type="button" size="sm" role="radio" aria-checked={mode === "existing"} variant={mode === "existing" ? "secondary" : "outline"} className={chip(mode === "existing")} onClick={() => { setMode("existing"); choose(groupId || groups[0].id); }} data-testid={`${testId}-existing`}>Befintlig grupp</Button>
      </div> : null}
      {mode === "new" ? <Field id={`${testId}-name`} label="Namn" required value={name} onChange={(value) => setName(value.slice(0, 80))} placeholder="Till exempel Tips i december" error={tried && nameProblem ? nameProblem : undefined} />
        : <Field id={`${testId}-group-select`} label="Välj grupp" value={groupId} onChange={choose} options={groups.map((group) => group.id)} optionLabels={Object.fromEntries(groups.map((group) => [group.id, group.name]))} />}
    </fieldset>}
    <RhythmFields value={effective} onChange={setPlan} testId={`${testId}-rhythm`} startField={false} defaultStartDay={fromDay} />
    <div className="field-stack">
      <label htmlFor={`${testId}-from`} className="text-xs font-medium">Första dagen</label>
      <div role="group" aria-label="Snabbval av dag" className="flex flex-wrap gap-1.5" data-testid={`${testId}-days`}>
        {days.map((entry) => <Button key={entry.day} type="button" size="sm" variant={fromDay === entry.day ? "secondary" : "outline"} aria-pressed={fromDay === entry.day} className={chip(fromDay === entry.day)}
          onClick={() => setFromDay(entry.day)} data-testid={`${testId}-day-${entry.day}`}>{entry.label}</Button>)}
      </div>
      <Input id={`${testId}-from`} type="date" value={fromDay} min={days[0]?.day} onChange={(event) => setFromDay(event.target.value)} className="max-w-48" data-testid={`${testId}-from`} />
    </div>
    <div className="space-y-1.5" aria-live="polite">
      <p className="text-xs font-medium">Så publiceras de</p>
      {"error" in spread ? <p className="text-sm text-destructive" data-testid={`${testId}-problem`}>{spread.error}</p>
        : <ol className="divide-y rounded-lg border text-sm" data-testid={`${testId}-times`}>
          {spread.map((entry, index) => <li key={entry.postId} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2" data-testid={`${testId}-time-${entry.postId}`}>
            <span className="w-5 shrink-0 text-xs tabular-nums text-muted-foreground">{index + 1}.</span>
            <span className="min-w-0 flex-1 truncate font-medium">{ordered.find((post) => post.id === entry.postId)?.title || words.untitled}</span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{dayText(entry.at, now)} kl. {toSwedishDateTimeInput(entry.at).slice(11, 16)}</span>
          </li>)}
        </ol>}
      <p className="text-xs text-muted-foreground">Svensk tid. Publiceras inom {JOB_EVERY_MINUTES} minuter efter vald tid. {words.gap}</p>
    </div>
    <CheckboxRow rowTestId={`${testId}-check`} checked={checked} onCheckedChange={(value) => setChecked(value === true)} label={words.check} />
    {error ? <p role="alert" className="text-sm text-destructive" data-testid={`${testId}-error`}>{error}</p> : null}
    <DialogActions cancel={{ onClick: onCancel }} primary={{ label: `Schemalägg (${ordered.length})`, type: "submit", icon: <CalendarClock />, busy, busyLabel: "Schemalägger…", disabledReason: tried ? reason : (!checked ? "Kryssa i rutan först." : ("error" in spread ? spread.error : null)), testId: `${testId}-confirm` }} />
  </form>;
}
