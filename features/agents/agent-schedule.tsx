"use client";

import { useMemo, useState } from "react";
import { ScheduleFields, type ScheduleFieldsConfig } from "@/features/workflow/schedule-fields";
import { AGENT_EVENTS, missionScheduleText, type AgentEventKey, type MissionSchedule } from "@/lib/agents/model";
import { AGENT_SCHEDULE_OPTIONS, calendarSchedule, eventSchedule, missionToRule, ruleToMission } from "@/lib/agents/schedule-rule";
import { swedishDayKey } from "@/lib/swedish-time";

const EVENT_HELP = "Högst 20 gånger i timmen, och en gång per sak. Det agenten själv ändrar startar aldrig samma agent igen.";

/**
 * Agentens När (2026-12-09, ärende 62 etapp 3): the shared "Hur ofta" of Driftronder (features/workflow/schedule-fields.tsx)
 * with the agents' named variants (lib/agents/schedule-rule.ts AGENT_SCHEDULE_OPTIONS) and "När något händer" as its extra way, the
 * same way Underhållsplaner adds Drifttimmar. The mission keeps its own schedule; this only translates (missionToRule / ruleToMission).
 */
export function AgentScheduleFields({ schedule, onChange, error }: { schedule: MissionSchedule; onChange: (schedule: MissionSchedule) => void; error?: string }) {
  const today = swedishDayKey(new Date());
  // The calendar chosen before "När något händer", so leaving the event goes back to it; and the event chosen before a calendar choice.
  const [remembered, setRemembered] = useState<MissionSchedule | null>(schedule.kind === "event" ? null : schedule);
  const [lastEvent, setLastEvent] = useState<AgentEventKey>(schedule.kind === "event" ? schedule.event : "deviation_created");
  const change = (next: MissionSchedule) => {
    if (next.kind === "event") setLastEvent(next.event); else setRemembered(next);
    onChange(next);
  };
  const calendar = calendarSchedule(schedule, remembered);
  const calendarKey = JSON.stringify(calendar);
  // The rule follows the calendar schedule's content, not its identity.
  const rule = useMemo(() => missionToRule(JSON.parse(calendarKey) as MissionSchedule, today), [calendarKey, today]);
  const event = schedule.kind === "event" ? schedule.event : null;
  const config: ScheduleFieldsConfig = {
    ...AGENT_SCHEDULE_OPTIONS,
    sentence: (next) => missionScheduleText(ruleToMission(next, calendar)),
    extra: {
      id: "event", label: "När något händer", chosen: Boolean(event),
      onChoose: () => change(eventSchedule(lastEvent, calendar)),
      // A calendar choice made from the event: the component sends the new rule right after, which replaces the event.
      onLeave: () => undefined,
      details: <span className="grid w-full gap-1.5">
        <select className="form-select w-full max-w-md" aria-label="Händelse" value={event ?? lastEvent} data-testid="agents-schedule-event"
          onChange={(select) => change(eventSchedule(select.target.value as AgentEventKey, schedule))}>
          {(Object.keys(AGENT_EVENTS) as AgentEventKey[]).map((key) => <option key={key} value={key}>{AGENT_EVENTS[key]}</option>)}
        </select>
        <span className="text-xs text-muted-foreground">{EVENT_HELP}</span>
      </span>,
      sentence: event ? AGENT_EVENTS[event] : "",
    },
  };
  return <div className="space-y-2" data-testid="agents-schedule">
    <ScheduleFields rule={rule} onChange={(next) => change(ruleToMission(next, calendar))} today={today} config={config} />
    {error ? <p className="text-xs text-destructive" data-testid="agents-problem-schedule">{error}</p> : null}
  </div>;
}
