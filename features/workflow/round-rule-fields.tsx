"use client";

import { SCHEDULE_PRESETS, type FormScheduleRule } from "@/lib/workflow/form-schedule";
import { ScheduleFields, type ScheduleFieldsConfig } from "./schedule-fields";

/** A round offers every choice of "Hur ofta", Vid användning included (2026-12-07); En gång is the agents' variant only (2026-12-09). */
const ROUND_SCHEDULE: ScheduleFieldsConfig = { presets: SCHEDULE_PRESETS.map((preset) => preset.id).filter((preset) => preset !== "once") };

/**
 * "Hur ofta" of a round (2026-10-27, 2026-10-28): the reference for all scheduling in Workflow (Enhetlighet, 2026-12-07).
 * The component itself is shared (./schedule-fields.tsx); a round shows all of it – the calendar choices and Vid användning,
 * Detaljer, Från and Slut, Klockslag, Beräknad tid and the calendar with the chosen day and the next occurrence.
 */
export function RoundRuleFields({ rule, onChange, today, holder = null }: {
  rule: FormScheduleRule;
  onChange: (rule: FormScheduleRule) => void;
  today: string;
  /** The work order that holds the round now, with its period: occurrences outside it are marked. */
  holder?: { title?: string; from?: string; to?: string } | null;
}) {
  return <ScheduleFields rule={rule} onChange={onChange} today={today} holder={holder} config={ROUND_SCHEDULE} />;
}
