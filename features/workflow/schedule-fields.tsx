"use client";

import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { CircleAlert, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RemoveButton } from "@/components/ui/remove-button";
import { NativeMonthGrid } from "@/components/native";
import { cn } from "@/lib/utils";
import { monthStart } from "@/lib/workflow/month-grid";
import { MONTH_WEEKS, OPT_IN_PRESETS, ROUND_DURATION_CHOICES, ROUND_DURATION_MAX, ROUND_TIME_PATTERN, SCHEDULE_COUNT_MAX, SCHEDULE_PRESETS, USAGE_MODE_LABEL, USAGE_MODES, addDays, applyMonthMode, applySchedulePreset, monthModeOf, occurrenceLastDay, occurrenceOn, roundDayLine, roundDurationText,
  ruleAnyDay, ruleClockText, ruleWeekdays, scheduleOccurrences, schedulePresetOf, scheduleRuleSentence, swedishOrdinal, upcomingOccurrences, type FormScheduleRule, type MonthMode, type MonthWeek, type SchedulePreset, type UsageMode } from "@/lib/workflow/form-schedule";
import { Segmented } from "./work-list";

const WEEKDAY_LETTERS = ["M", "T", "O", "T", "F", "L", "S"];
const WEEKDAY_NAMES = ["Måndag", "Tisdag", "Onsdag", "Torsdag", "Fredag", "Lördag", "Söndag"];
const MONTH_WEEK_LABEL: Record<string, string> = { "1": "Första", "2": "Andra", "3": "Tredje", "4": "Fjärde", "-1": "Sista" };
type EndMode = "never" | "date" | "count";
const label = "grid content-start gap-1.5 text-xs font-medium text-muted-foreground";
const chip = "touch:min-h-11";
/** The height of one row of controls: 44 px under 1024 px and on a touch screen, else the control height. */
const ROW = "min-h-11 lg:min-h-[var(--control-h)]";
const CALENDAR_PRESETS = SCHEDULE_PRESETS.filter((preset) => !OPT_IN_PRESETS.includes(preset.id)).map((preset) => preset.id);
const MONTH_MODES_DEFAULT: readonly MonthMode[] = ["date", "weekday"];

/** A row of buttons where exactly one is chosen (a radio group with arrow keys), wrapping on a narrow screen. */
function ChoiceButtons<T extends string>({ label: name, value, options, onChange, testId }: { label: string; value: T; options: readonly { id: T; label: string }[]; onChange: (value: T) => void; testId?: string }) {
  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = options[(index + step + options.length) % options.length]!;
    onChange(next.id);
    (event.currentTarget.parentElement?.children[(index + step + options.length) % options.length] as HTMLElement | undefined)?.focus();
  };
  return <div role="radiogroup" aria-label={name} className="flex flex-wrap gap-1.5" data-testid={testId}>
    {options.map((option, index) => { const on = option.id === value;
      return <Button key={option.id} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} variant={on ? "default" : "outline"} className={chip}
        onClick={() => onChange(option.id)} onKeyDown={(event) => move(event, index)} data-testid={testId ? `${testId}-${option.id}` : undefined}>{option.label}</Button>; })}
  </div>;
}

/** One fixed row of the schedule: a label above and a slot that keeps its height whatever is chosen (2026-10-28). */
function FixedRow({ title, slot, testId, children }: { title: string; /** The slot's fixed height (Tailwind classes). */ slot: string; testId: string; children: ReactNode }) {
  return <div className="grid content-start gap-1.5" data-testid={testId}><span className="text-xs font-medium text-muted-foreground">{title}</span>
    <div className={cn("flex flex-col items-start gap-2 sm:flex-row sm:flex-wrap sm:content-start sm:items-center", slot)} data-testid={`${testId}-slot`}>{children}</div></div>;
}

/**
 * An extra way of "Hur ofta" beside the calendar choices, with its own Detaljer (Drifttimmar on a maintenance plan). While it is
 * chosen the calendar rows (Från, Slut, Klockslag, the calendar) are not shown – they have no meaning for it – and its sentence
 * stands at the top.
 */
export type ScheduleExtraMode = { id: string; label: string; chosen: boolean; onChoose: () => void; /** A calendar choice was made while it was chosen. */ onLeave: () => void; details: ReactNode; sentence: string };

/**
 * What a schedule shows (Enhetlighet, 2026-12-07: "Driftronder för all schemaläggning och alla intervall"): every function
 * with a recurring time uses this one component, with only its relevant settings. Left out = as Ny driftrond has it.
 */
export type ScheduleFieldsConfig = {
  /** The quick choices offered, in the shared order; Vid användning only where it is listed (the rounds). */
  presets?: readonly SchedulePreset[];
  /** Detaljer: the weekdays (and "Någon dag under veckan") for a weekly rhythm. */
  weekdays?: boolean;
  /** Detaljer: "Den N:e" or "En veckodag" for a monthly rhythm. */
  monthWeekday?: boolean;
  /** Slut: Tills vidare, Till datum and Antal gånger (`count`). */
  end?: boolean; count?: boolean;
  /** Klockslag (valfritt). */
  time?: boolean;
  /** Beräknad tid (valfritt) and its largest value in minutes; false: not shown. */
  duration?: { max: number } | false;
  /** The label of the start date: "Från", or "Första gången" on a plan; or one per quick choice (the agents: Första veckan, Datum). */
  startLabel?: string | ((preset: SchedulePreset) => string);
  /*
   * Agenternas varianter (2026-12-09, ärende 62 etapp 3): named, opt-in, left out = as Ny driftrond has it. The agents'
   * options are lib/agents/schedule-rule.ts AGENT_SCHEDULE_OPTIONS; rounds and plans never set them.
   */
  /** Detaljer for a weekly rhythm: "Någon dag under veckan" beside the weekdays (default on). */
  anyDay?: boolean;
  /** Detaljer for Varje månad: the ways of choosing the day, in order (default "date" and "weekday"); "first_weekday" and "last_day" are Första vardagen and Sista dagen (`monthDay`). */
  monthModes?: readonly MonthMode[];
  /** The weeks "En veckodag" offers (default the first to the fourth and the last); a single week stands as a word. */
  monthWeeks?: readonly MonthWeek[];
  /** Flera klockslag: the klockslag is required, and up to `max` klockslag the same day in all (`times`). Off: one optional klockslag. */
  times?: { max: number };
  /** Från only for these quick choices (the agents: Varannan vecka's first week and En gång's day); left out: always. */
  startFor?: readonly SchedulePreset[];
  /** Eget: the largest interval (every N days, weeks or months). */
  intervalMax?: number;
  /** Detaljer when a calendar choice has nothing more to choose (in place of "Inga fler val"): e.g. how a plan counts its next day. */
  calendarDetails?: ReactNode;
  /** The sentence at the top, when the caller says more than the rule (a plan's way of counting). */
  sentence?: (rule: FormScheduleRule) => string;
  extra?: ScheduleExtraMode | null;
  /** The test ids' prefix ("round"); a second schedule on a page would get its own. */
  testId?: string;
  /** The name of what is planned in the day box ("ingen rond den dagen"). */
  noun?: string;
};

/**
 * "Hur ofta" (2026-10-27, 2026-10-28; shared since 2026-12-07): what the time rules do, said in one plain sentence at the top
 * that follows every change ("Varje vardag kl. 07:00, ca 30 min, från 14 okt 2026, tills vidare"); quick choices – Varje dag,
 * Varje vardag, Varje vecka, Varannan vecka, Varje månad, Varje år and Eget, and for a round Vid användning; a fixed row Detaljer that
 * always shows the choice that applies (interval and unit for Eget, the weekdays M–S, "den N:e" or "första … sista <veckodag>", the
 * usage choice), or "Inga fler val"; Från and the end on one row (Tills vidare, Till datum or Efter N gånger); Klockslag and Beräknad
 * tid, both optional (none = the whole day); and a preview: a month calendar with the occurrences in green and beside it (under it on
 * a phone) a fixed box with the chosen day, the time and the next occurrence. Every row has a fixed place and height, so nothing moves
 * when a quick choice is pressed (2026-10-28). When the round's work order is known, occurrences outside its period are marked.
 * Vid användning (2026-12-07) has no calendar, klockslag or next occurrence: they have no meaning there and are not shown. The rules
 * are lib/workflow/form-schedule.ts – the same engine that computes the occurrences everywhere; nothing here interprets a rule on its own.
 * A choice made with a button tells the page it is changed (a change event), so Spara-regeln's question also covers it.
 */
export function ScheduleFields({ rule, onChange, today, holder = null, config = {} }: {
  rule: FormScheduleRule;
  onChange: (rule: FormScheduleRule) => void;
  today: string;
  /** The work order that holds the round now, with its period: occurrences outside it are marked. */
  holder?: { title?: string; from?: string; to?: string } | null;
  config?: ScheduleFieldsConfig;
}) {
  const id = config.testId ?? "round";
  const noun = config.noun ?? "rond";
  const presets = config.presets ?? CALENDAR_PRESETS;
  const offered = SCHEDULE_PRESETS.filter((preset) => presets.includes(preset.id));
  const showEnd = config.end ?? true, showCount = config.count ?? true, showTime = config.time ?? true;
  const duration = config.duration === false ? null : config.duration ?? { max: ROUND_DURATION_MAX };
  const intervalMax = config.intervalMax ?? 366;
  const root = useRef<HTMLDivElement>(null);
  const [custom, setCustom] = useState(() => schedulePresetOf(rule) === "custom");
  const extra = config.extra?.chosen ? config.extra : null;
  // En gång (the agents' variant) is a rule that ends after its first time; read as such only where it is offered.
  const once = presets.includes("once") && rule.count === 1;
  const preset: SchedulePreset = custom ? "custom" : once ? "once" : schedulePresetOf(rule);
  const usage: UsageMode | null = !extra && rule.usage ? rule.usage : null;
  const monthModes = config.monthModes ?? MONTH_MODES_DEFAULT;
  const monthWeeks = config.monthWeeks ?? MONTH_WEEKS;
  const [endMode, setEndMode] = useState<EndMode>(() => rule.endDate ? "date" : rule.count ? "count" : "never");
  const [anchor, setAnchor] = useState(() => rule.startDate > today ? rule.startDate : today);
  const [selected, setSelected] = useState<string | null>(null);
  const [clock, setClock] = useState(rule.time ?? "");
  // Flera klockslag: the further times as typed (a half-typed time is kept here, never sent).
  const [moreClocks, setMoreClocks] = useState<string[]>(() => rule.times ?? []);
  // A choice made with a button raises no input event of its own: say it, so the page's question about changes covers it too.
  const changed = () => root.current?.dispatchEvent(new Event("change", { bubbles: true }));
  const emit = (next: FormScheduleRule) => { onChange(next); changed(); };
  const change = (patch: Partial<FormScheduleRule>) => emit({ ...rule, ...patch });
  const choosePreset = (next: SchedulePreset | string) => {
    if (config.extra && next === config.extra.id) { setCustom(false); config.extra.onChoose(); changed(); return; }
    // A calendar choice made from the extra way leaves it (the caller goes back to calendar time).
    if (extra) extra.onLeave();
    // Out of En gång: the rule no longer ends after one time.
    const { count: _count, ...uncounted } = rule;
    void _count;
    const from = preset === "once" ? uncounted : rule;
    if (next === "custom") {
      setCustom(true);
      // Out of Vid användning: Eget starts from the rule's own calendar rhythm, kept while the control was at use.
      const { usage: _usage, ...calendarRule } = from;
      void _usage;
      emit(calendarRule);
      return;
    }
    setCustom(false);
    // Vid användning has no count: the end is kept as a date or Tills vidare.
    if (next === "usage" && endMode === "count") setEndMode("never");
    const applied = applySchedulePreset(from, next as Exclude<SchedulePreset, "custom">);
    // Varje månad where the caller offers other ways of choosing the day (the agents): the first one offered.
    emit(next === "month" && !monthModes.includes(monthModeOf(applied)) ? applyMonthMode(applied, monthModes[0] ?? "date", monthWeeks) : applied);
  };
  const chooseEnd = (mode: EndMode) => {
    setEndMode(mode);
    if (mode === "never") change({ endDate: "", count: undefined });
    if (mode === "date") change({ count: undefined, endDate: rule.endDate || addDays(rule.startDate > today ? rule.startDate : today, 365) });
    if (mode === "count") change({ endDate: "", count: rule.count ?? 10 });
  };
  // An empty or half-typed klockslag is no klockslag: the round is for the whole day until a whole time is given.
  // With Flera klockslag the klockslag is required: a half-typed or emptied one keeps the rule's klockslag until a whole time is given.
  const changeClock = (value: string) => {
    setClock(value);
    if (ROUND_TIME_PATTERN.test(value)) change({ time: value });
    else if (!config.times) change({ time: undefined });
  };
  const timesMax = config.times?.max ?? 1;
  const changeMoreClocks = (next: string[]) => {
    setMoreClocks(next);
    const whole = next.filter((value) => ROUND_TIME_PATTERN.test(value));
    const { times: _times, ...rest } = rule;
    void _times;
    emit(whole.length ? { ...rest, times: whole } : rest);
  };
  const changeDuration = (minutes: number | undefined) => change({ durationMinutes: minutes && minutes > 0 ? Math.min(duration?.max ?? ROUND_DURATION_MAX, Math.round(minutes)) : undefined });
  const unit = rule.frequency === "DAILY" ? (rule.interval === 1 ? "dag" : "dagar") : rule.frequency === "WEEKLY" ? (rule.interval === 1 ? "vecka" : "veckor") : (rule.interval === 1 ? "månad" : "månader");
  const weekdays = ruleWeekdays(rule);
  const monthMode = monthModeOf(rule);
  const onWeekday = monthMode === "weekday";
  const showMonthMode = (config.monthWeekday ?? true) && !usage && rule.frequency === "MONTHLY" && !(preset === "year");
  const showWeekdays = (config.weekdays ?? true) && !usage && rule.frequency === "WEEKLY";
  // Någon dag under veckan (2026-12-01, issue #12): the week's round is done some day before Sunday, not on a fixed weekday.
  const offerAnyDay = config.anyDay ?? true;
  const anyDay = offerAnyDay && ruleAnyDay(rule);
  const monthModeLabel: Record<MonthMode, string> = { date: `Den ${swedishOrdinal(Number(rule.startDate.slice(8, 10)))}`, weekday: "En veckodag", first_weekday: "Första vardagen", last_day: "Sista dagen" };
  const showStart = !config.startFor || config.startFor.includes(preset);
  const startLabel = typeof config.startLabel === "function" ? config.startLabel(preset) : config.startLabel ?? "Från";
  const noDetails = !extra && !usage && preset !== "custom" && !showWeekdays && !showMonthMode;
  const calendar = !extra && !usage;
  const endModes = [{ value: "never" as const, label: "Tills vidare" }, { value: "date" as const, label: "Till datum" }, ...(showCount && !usage ? [{ value: "count" as const, label: "Antal gånger" }] : [])];
  const period = holder?.from && holder.to ? { from: holder.from, to: holder.to } : null;
  const outside = (day: string) => Boolean(period && (day < period.from || day > period.to));
  const next = useMemo(() => upcomingOccurrences(rule, today, 8), [rule, today]);
  const outsideCount = calendar ? next.filter(outside).length : 0;
  const values = useMemo(() => {
    const first = monthStart(anchor);
    // Six weeks from the month's first Monday: the grid always shows six rows (fixedWeeks).
    const days = scheduleOccurrences(rule, addDays(first, -7), addDays(first, 42), 60);
    // Någon dag under veckan: every day of the occurrence's week is marked, from its first day to the Sunday.
    const marked = days.flatMap((day) => { const out = [day]; for (let following = addDays(day, 1); following <= occurrenceLastDay(rule, day); following = addDays(following, 1)) out.push(following); return out.map((item) => [item, day] as const); });
    return Object.fromEntries(marked.map(([item, day]) => [item, outside(day) ? 2 : 1]));
  }, [rule, anchor]); // eslint-disable-line react-hooks/exhaustive-deps -- `outside` follows the holder's period, read on every render
  const selectedIsOccurrence = Boolean(selected && occurrenceOn(rule, selected));
  const choices = [...offered.map((option) => ({ id: option.id as string, label: option.label })), ...(config.extra ? [{ id: config.extra.id, label: config.extra.label }] : [])];
  const sentence = extra ? extra.sentence : config.sentence ? config.sentence(rule) : scheduleRuleSentence(rule);

  return <div ref={root} className="grid gap-4" data-testid={`${id}-rule`} data-usage={usage ?? undefined}>
    {/* Room for three lines on a phone and two on a wider screen, so a longer sentence never pushes the rows below. */}
    <p className="min-h-[4.75rem] rounded-lg bg-secondary/60 px-3 py-2 text-sm font-medium text-foreground sm:min-h-[3.5rem]" aria-live="polite" data-testid={`${id}-rule-sentence`}>{sentence}</p>
    <ChoiceButtons label="Hur ofta" value={extra ? extra.id : preset} options={choices} onChange={choosePreset} testId={`${id}-preset`} />
    {/* Detaljer (2026-10-28): always there, as high as its largest content (three rows on a phone, two wider). */}
    <FixedRow title="Detaljer" testId={`${id}-details`} slot="min-h-[calc(3*2.75rem+1.5rem)] sm:min-h-[calc(2*2.75rem+0.5rem)] lg:min-h-[calc(2*var(--control-h)+0.5rem)]">
      {extra ? extra.details : null}
      {/* Vid användning (2026-12-07): before each use, or once per day of use (per arbetsskift is left out by decision). */}
      {usage ? <Segmented label="När kontrollen görs" value={usage} testId={`${id}-usage`} options={USAGE_MODES.map((mode) => ({ value: mode, label: USAGE_MODE_LABEL[mode] }))} onChange={(mode) => change({ usage: mode })} /> : null}
      {usage ? <span className={cn("flex items-center text-sm text-muted-foreground", ROW)} data-testid={`${id}-usage-help`}>{usage === "PER_USE_DAY" ? "En godkänd kontroll gäller resten av dagen. Inget blir försenat de dagar utrustningen inte används." : "Varje kontroll gäller den användning den görs inför. En ny kontroll kan alltid startas."}</span> : null}
      {!extra && !usage && preset === "custom" ? <span className={cn("flex items-center gap-2 text-sm text-foreground", ROW)} data-testid={`${id}-custom`}>Var
        <Input className="w-20" type="number" min={1} max={intervalMax} value={rule.interval} aria-label={`Var … ${unit}`} data-testid={`${id}-interval`}
          onChange={(event) => change({ interval: Math.max(1, Math.min(intervalMax, Number(event.target.value) || 1)) })} />
        <select className="form-select w-32" aria-label="Enhet" value={rule.frequency} data-testid={`${id}-unit`}
          onChange={(event) => { const frequency = event.target.value as FormScheduleRule["frequency"]; change({ frequency, weekdays: frequency === "WEEKLY" ? weekdays : [], monthWeek: undefined, monthWeekday: undefined, ...(frequency === "WEEKLY" ? {} : { anyDay: undefined }) }); }}>
          <option value="DAILY">Dagar</option><option value="WEEKLY">Veckor</option><option value="MONTHLY">Månader</option></select></span> : null}
      {showWeekdays && offerAnyDay ? <Segmented label="Vilken dag i veckan" value={anyDay ? "any" : "fixed"} testId={`${id}-week-kind`}
        options={[{ value: "fixed", label: "Valda dagar" }, { value: "any", label: "Någon dag under veckan" }]}
        onChange={(kind) => change({ anyDay: kind === "any" ? true : undefined })} /> : null}
      {showWeekdays && anyDay ? <span className={cn("flex items-center text-sm text-muted-foreground", ROW)} data-testid={`${id}-any-day`}>Syns från måndag och ska vara gjord senast söndag.</span> : null}
      {showWeekdays && !anyDay ? <div className="grid w-full max-w-[22rem] grid-cols-7 gap-1 sm:w-auto" role="group" aria-label="Veckodagar" data-testid={`${id}-weekdays`}>{WEEKDAY_LETTERS.map((letter, index) => { const weekday = index + 1; const on = weekdays.includes(weekday);
        // A weekday pressed changes the days; the last one cannot be taken away (a weekly round is done on some day).
        return <Button key={weekday} type="button" className={cn("min-w-0 px-0 sm:min-w-11", chip)} variant={on ? "default" : "outline"} aria-pressed={on} aria-label={WEEKDAY_NAMES[index]} title={WEEKDAY_NAMES[index]}
          onClick={() => { const nextDays = on ? weekdays.filter((item) => item !== weekday) : [...weekdays, weekday].sort((a, b) => a - b); if (nextDays.length) change({ weekdays: nextDays }); }}>{letter}</Button>; })}</div> : null}
      {showMonthMode ? <div className="contents" data-testid={`${id}-month-mode`}>
        {/* The ways offered (`monthModes`): Den N:e and En veckodag for a round; the agents' Första vardagen, Sista dagen and En veckodag. */}
        <Segmented label="Vilken dag i månaden" value={monthMode} testId={`${id}-month-kind`}
          options={monthModes.map((mode) => ({ value: mode, label: monthModeLabel[mode] }))}
          onChange={(kind) => emit(applyMonthMode(rule, kind, monthWeeks))} />
        {onWeekday ? <span className="flex items-center gap-2">
          {monthWeeks.length > 1 ? <select className="form-select w-28" aria-label="Vilken" value={String(rule.monthWeek)} data-testid={`${id}-month-week`} onChange={(event) => change({ monthWeek: Number(event.target.value) as MonthWeek })}>
            {monthWeeks.map((week) => <option key={week} value={String(week)}>{MONTH_WEEK_LABEL[String(week)]}</option>)}</select>
            : <span className="text-sm text-foreground" data-testid={`${id}-month-week`}>{MONTH_WEEK_LABEL[String(rule.monthWeek ?? monthWeeks[0] ?? 1)]}</span>}
          <select className="form-select w-32" aria-label="Veckodag" value={String(rule.monthWeekday)} data-testid={`${id}-month-weekday`} onChange={(event) => change({ monthWeekday: Number(event.target.value) })}>
            {WEEKDAY_NAMES.map((name, index) => <option key={name} value={String(index + 1)}>{name}</option>)}</select>
        </span> : null}
      </div> : null}
      {!extra && !usage && config.calendarDetails ? config.calendarDetails : null}
      {noDetails && !config.calendarDetails ? <span className={cn("flex items-center text-sm text-muted-foreground", ROW)} data-testid={`${id}-no-details`}>Inga fler val</span> : null}
    </FixedRow>
    {/* Från and Slut on one row (2026-10-28: no empty gap): the end's date or count stands to the right of its choice in
        a slot of fixed size, with a short grey text for Tills vidare, so nothing moves when the end is changed. For Vid användning
        they are the control's validity. */}
    {extra || !(showStart || showEnd) ? null : <div className="grid gap-3 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
      {showStart ? <label className={label}>{startLabel}<Input type="date" value={rule.startDate} data-testid={`${id}-start-date`} onChange={(event) => { if (event.target.value) change({ startDate: event.target.value }); }} /></label> : null}
      {showEnd ? <div className="grid content-start gap-1.5"><span className="text-xs font-medium text-muted-foreground">{usage ? "Gäller" : "Slut"}</span>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label={usage ? "Gäller" : "Slut"} value={endMode === "count" && usage ? "never" : endMode} onChange={chooseEnd} testId={`${id}-end`} options={endModes} />
          <div className={cn("flex w-44 items-center", ROW)} data-testid={`${id}-end-slot`}>
            {endMode === "date" ? <Input type="date" aria-label="Till och med" value={rule.endDate} min={rule.startDate} data-testid={`${id}-end-date`} onChange={(event) => change({ endDate: event.target.value })} /> : null}
            {endMode === "count" && !usage ? <span className="flex items-center gap-2"><Input className="w-24" type="number" min={1} max={SCHEDULE_COUNT_MAX} aria-label="Antal gånger" value={rule.count ?? 1} data-testid={`${id}-count`}
              onChange={(event) => change({ count: Math.max(1, Math.min(SCHEDULE_COUNT_MAX, Number(event.target.value) || 1)) })} /><span className="text-sm text-foreground">gånger</span></span> : null}
            {endMode === "never" || (endMode === "count" && usage) ? <span className="text-sm text-muted-foreground">Inget slutdatum</span> : null}
          </div>
        </div>
      </div> : null}
    </div>}
    {/* Klockslag and beräknad tid (2026-10-28: "hur planeras det?"): optional; the same controls whatever is chosen. A usage
        control has no klockslag (it is done when the equipment is to be used). */}
    {(showTime && calendar) || duration ? <div className="grid gap-3 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]" data-testid={`${id}-time-row`}>
      {showTime && calendar ? <label className={label}>{config.times ? "Klockslag" : "Klockslag (valfritt)"}<Input type="time" value={clock} required={Boolean(config.times)} data-testid={`${id}-time`} onChange={(event) => changeClock(event.target.value)} /></label> : null}
      {/* Flera klockslag (the agents' variant, 2026-12-09): more times the same day, each with its bin, up to the caller's max. */}
      {config.times && showTime && calendar ? <div className="grid content-start gap-1.5"><span className="text-xs font-medium text-muted-foreground">Fler klockslag (valfritt)</span>
        <div className={cn("flex flex-wrap items-center gap-2", ROW)} data-testid={`${id}-times`}>
          {moreClocks.map((value, index) => <span key={index} className="flex items-center gap-1">
            <Input className="w-28" type="time" value={value} aria-label={`Klockslag ${index + 2}`} data-testid={`${id}-time-${index + 2}`} onChange={(event) => changeMoreClocks(moreClocks.map((item, at) => at === index ? event.target.value : item))} />
            <RemoveButton label={`Ta bort klockslag ${index + 2}`} onClick={() => changeMoreClocks(moreClocks.filter((_, at) => at !== index))} data-testid={`${id}-time-remove-${index + 2}`} />
          </span>)}
          {moreClocks.length < timesMax - 1 ? <Button type="button" variant="outline" className={chip} onClick={() => changeMoreClocks([...moreClocks, "15:00"])} data-testid={`${id}-time-add`}><Plus />Klockslag</Button> : null}
        </div></div> : null}
      {duration ? <div className={cn("grid content-start gap-1.5", !(showTime && calendar) && "sm:col-span-2")}><span id={`${id}-duration-label`} className="text-xs font-medium text-muted-foreground">Beräknad tid (valfritt)</span>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-labelledby={`${id}-duration-label`} data-testid={`${id}-duration`}>
          {ROUND_DURATION_CHOICES.map((minutes) => { const on = rule.durationMinutes === minutes;
            // Pressed again, a quick choice is taken away (no beräknad tid).
            return <Button key={minutes} type="button" className={chip} variant={on ? "default" : "outline"} aria-pressed={on} data-testid={`${id}-duration-${minutes}`}
              onClick={() => changeDuration(on ? undefined : minutes)}>{roundDurationText(minutes)}</Button>; })}
          <span className="flex items-center gap-2"><Input className="w-20" type="number" min={1} max={duration.max} aria-label="Beräknad tid i minuter" placeholder="Eget" value={rule.durationMinutes ?? ""} data-testid={`${id}-duration-minutes`}
            onChange={(event) => changeDuration(event.target.value ? Number(event.target.value) : undefined)} /><span className="text-sm text-foreground">min</span></span>
        </div>
      </div> : null}
    </div> : null}
    {/* Förhandsvisning (2026-10-28): the month (always six rows) with the occurrences in green, outside the work order's
        period in amber; beside it on a wide screen – under it on a phone – a fixed box for the chosen day, the time and the next
        occurrence. The box's rows are always there, so nothing moves when a day or a choice changes. Not for Vid användning or an
        extra way: they have no calendar days. */}
    {calendar ? <div className="grid gap-4 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] md:items-start" data-testid={`${id}-preview`}>
      <NativeMonthGrid anchor={anchor} today={today} selected={selected} values={values} testId={`${id}-month`} fixedWeeks
        format={(value) => value === 2 ? "!" : ""} valueLabel={(value) => value === 2 ? "tillfälle utanför arbetsorderns period" : "tillfälle"} tone={(value) => value === 2 ? "warning" : "success"}
        onSelect={setSelected} onMoveMonth={(offset) => setAnchor(monthStart(anchor, offset))} onToday={() => { setAnchor(today); setSelected(today); }} />
      <div className="grid gap-3 rounded-lg border bg-muted/30 p-3 text-sm" data-testid={`${id}-day-box`}><dl className="grid grid-cols-2 gap-3">
        <div className="col-span-2 grid gap-0.5"><dt className="text-xs font-medium text-muted-foreground">Vald dag</dt>
          <dd className="min-h-10" aria-live="polite" data-testid={`${id}-day-line`}>
            {selected ? <span className={selectedIsOccurrence ? "font-medium text-foreground" : "text-muted-foreground"}>{roundDayLine(rule, selected).replace("ingen rond", `ingen ${noun}`)}{outside(selected) && selectedIsOccurrence ? " · utanför arbetsorderns period" : ""}</span>
              : <span className="text-muted-foreground">Välj en dag i kalendern.</span>}</dd></div>
        {showTime ? <div className="grid gap-0.5"><dt className="text-xs font-medium text-muted-foreground">Klockslag</dt><dd data-testid={`${id}-box-time`}>{rule.time ? ruleClockText(rule) : "Hela dagen"}</dd></div> : null}
        {duration ? <div className="grid gap-0.5"><dt className="text-xs font-medium text-muted-foreground">Beräknad tid</dt><dd data-testid={`${id}-box-duration`}>{rule.durationMinutes ? `ca ${roundDurationText(rule.durationMinutes)}` : "Inte angiven"}</dd></div> : null}
        <div className="col-span-2 grid gap-0.5"><dt className="text-xs font-medium text-muted-foreground">Nästa tillfälle</dt><dd className="min-h-10" data-testid={`${id}-box-next`}>{next[0] ? roundDayLine(rule, next[0]) : "Inga fler tillfällen"}</dd></div></dl>
        {/* Room for the warning always, so it never pushes anything when it comes or goes. */}
        <div className="min-h-10">{outsideCount ? <p role="status" className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-300" data-testid={`${id}-outside-period`}><CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {outsideCount === 1 ? "Ett" : outsideCount} av de närmaste tillfällena ligger utanför arbetsorderns period ({period!.from}–{period!.to}).</p> : null}</div>
      </div>
    </div> : null}
  </div>;
}
