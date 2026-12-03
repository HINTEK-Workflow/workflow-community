"use client";

import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { clockOfMinutes, DEFAULT_WORKDAY, workdayInput, type Workday } from "@/lib/workflow/work-schedule";

/**
 * Arbetstid (2026-10-30), beside the weekly hours in Tid → Arbetstid: "Ingen fast arbetstid" for the person (hourly
 * staff: no weekly target, no capacity, never "saknar tidrapport") and the company's workday (admins; only a suggestion in the
 * time report – time on another day starts there). The same parts on the computer and on the phone's Arbetstid screen.
 * Spara-regeln (2026-12-02): the whole Arbetstid is one form with ONE Spara (useScheduleDraft below); no part saves on its own.
 */

/** Ingen fast arbetstid: the person's own choice, saved with their weekly hours. */
export function NoFixedHoursField({ checked, onChange, disabled = false }: { checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <label className="mt-3 flex items-start gap-2.5 text-sm" data-testid="schedule-no-fixed-hours">
    <Checkbox className="mt-0.5" checked={checked} disabled={disabled} onCheckedChange={(value) => onChange(value === true)} />
    <span>Ingen fast arbetstid<span className="block text-xs text-muted-foreground">Timanställd: inget veckomål och ingen kapacitet i planeringen.</span></span>
  </label>;
}

/** Företagets arbetsdag (admins): start and end, saved with the form's one Spara. */
export function WorkdayFields({ start, end, problem, onStart, onEnd }: { start: string; end: string; problem: string | null; onStart: (value: string) => void; onEnd: (value: string) => void }) {
  return <div className="rounded-xl border bg-muted/30 p-4" data-testid="schedule-workday">
    <p className="text-sm font-semibold">Företagets arbetsdag</p>
    <p className="mt-1 text-xs text-muted-foreground">Används som förslag när du skriver in tid för en annan dag.</p>
    <div className="mt-3 flex flex-wrap items-end gap-2">
      <label className="field-label min-w-28 flex-1 text-xs font-medium text-muted-foreground">Start<Input type="time" value={start} onChange={(event) => onStart(event.target.value)} aria-invalid={problem ? true : undefined} data-testid="schedule-workday-start" /></label>
      <label className="field-label min-w-28 flex-1 text-xs font-medium text-muted-foreground">Slut<Input type="time" value={end} onChange={(event) => onEnd(event.target.value)} aria-invalid={problem ? true : undefined} data-testid="schedule-workday-end" /></label>
    </div>
    <DisabledReason id="schedule-workday-reason" reason={problem} />
  </div>;
}

/** What one Spara on Arbetstid sends: the person's own hours always, the standard and the workday only when they were changed. */
export type ScheduleInput = { scope: "ORGANIZATION" | "MEMBER"; minutes: number | null; noFixedHours?: boolean };
export type ScheduleParts = { member: ScheduleInput; organization?: ScheduleInput; workday?: Workday };
type ScheduleFacts = { organizationWeeklyWorkMinutes: number; memberWeeklyWorkMinutes: number | null; noFixedHours?: boolean; canEditOrganization: boolean };

const toMinutes = (value: string) => Math.round(Number(value.replace(",", ".")) * 60);

/** The Arbetstid form's values, on the computer and on the phone alike, and what its one Spara sends (`parts`), or why it cannot (`problem`). */
export function useScheduleDraft(schedule: ScheduleFacts, workday?: Workday) {
  const [organizationHours, setOrganizationHours] = useState(String(schedule.organizationWeeklyWorkMinutes / 60));
  const [memberHours, setMemberHours] = useState(schedule.memberWeeklyWorkMinutes === null ? "" : String(schedule.memberWeeklyWorkMinutes / 60));
  const [noFixedHours, setNoFixedHours] = useState(Boolean(schedule.noFixedHours));
  const savedStart = workday?.startMinutes ?? DEFAULT_WORKDAY.startMinutes;
  const savedEnd = workday?.endMinutes ?? DEFAULT_WORKDAY.endMinutes;
  const [workStart, setWorkStart] = useState(clockOfMinutes(savedStart));
  const [workEnd, setWorkEnd] = useState(clockOfMinutes(savedEnd === 1440 ? 1439 : savedEnd));
  const day = workdayInput(workStart, workEnd);
  const showsWorkday = Boolean(schedule.canEditOrganization && workday);
  const organizationMinutes = toMinutes(organizationHours);
  const organizationProblem = schedule.canEditOrganization && (!organizationHours.trim() || !Number.isFinite(organizationMinutes) || organizationMinutes < 0) ? "Skriv organisationens standard i timmar per vecka." : null;
  const memberMinutes = memberHours.trim() ? toMinutes(memberHours) : null;
  const memberProblem = memberMinutes !== null && (!Number.isFinite(memberMinutes) || memberMinutes < 0) ? "Skriv din arbetstid som timmar per vecka, till exempel 37,5." : null;
  const workdayProblem = showsWorkday ? day.problem || null : null;
  const parts = (): ScheduleParts => ({
    member: { scope: "MEMBER", minutes: memberMinutes, ...(workday ? { noFixedHours } : {}) },
    ...(schedule.canEditOrganization && !organizationProblem && organizationMinutes !== schedule.organizationWeeklyWorkMinutes ? { organization: { scope: "ORGANIZATION" as const, minutes: organizationMinutes } } : {}),
    ...(showsWorkday && day.workday && (day.workday.startMinutes !== savedStart || day.workday.endMinutes !== savedEnd) ? { workday: day.workday } : {}),
  });
  return {
    organizationHours, setOrganizationHours, memberHours, setMemberHours, noFixedHours, setNoFixedHours,
    workStart, setWorkStart, workEnd, setWorkEnd, showsWorkday, workdayProblem,
    problem: memberProblem ?? organizationProblem ?? workdayProblem, parts,
  };
}
