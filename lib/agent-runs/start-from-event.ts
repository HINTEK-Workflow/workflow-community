// The engine's third entrance: a mission started by an event (agenten steg 6, 2026-12-13; docs/agent-design.md avsnitt 5) – a new
// work order, a machine alarm – according to a mission the person has set up themselves. Built on the second entrance
// (lib/agent-runs/start-from-schedule.ts): the same work, the same refusals in the same order and the same contract with the owner.
// An event is told by the place where it happened (lib/agents/events.ts emitAgentEvent), which queues a run for every active
// mission on it; the job runs it as the owner, and the mission's runner (lib/agents/runners.ts) comes in here.
//
// What this entrance adds is the event's own record, and only as the owner may read it:
// - nothing is read when the owner's role, rights or the company's modules no longer cover what the event is about
//   (lib/agent-runs/event-record.ts eventRefusal);
// - the record is fetched with the owner's own read tool, through the same route as in Workflow, so the route decides the right and
//   the record. A record the owner may not read, or that is gone, stops the run with nothing told – its title neither;
// - the record goes into the run's data as `händelse`, beside what the rules fetched, with names as placeholders and cut by the
//   company's choices like the rest (lib/agents/ai-sharing.ts). A machine alarm also needs the company's choice Maskinanalys.
//
// Reading and proposals only (design: "Schema och händelser får aldrig utföra"): a write the model asks for becomes a proposal that
// waits for the owner's Godkänn, also under the owner's Tillåt alltid – that is the second entrance's doing, and this one has no
// way around it. Provkör saves nothing.
import "server-only";
import { currentPrincipal, runAsAi } from "@/lib/integrations/principal";
import type { Context } from "@/lib/kfid/server";
import { ToolError } from "@/lib/tools/call-route";
import { organizationModuleOn } from "@/lib/workflow/modules";
import { hasWorkflowPermission, type WorkflowPermissionAction, type WorkflowPermissionSubject } from "@/lib/workflow/permissions";
import { EVENT_RECORD_GONE_TEXT, eventReadTool, eventRecord, eventRefusal, type RunEvent } from "./event-record";
import { runMissionWork, type ScheduledInput, type ScheduledOutcome, type ScheduleDeps } from "./start-from-schedule";

/**
 * The event's own stop – nothing of the event was told. `owner`: a role, right or module lost (the mission pauses); `module`:
 * Underhåll is off (passes by itself); `record`: the record is gone or not the owner's to read (this run does nothing).
 */
export type EventStop = { used: false; reason: string; stop: "owner" | "module" | "record" };
export type EventOutcome = ScheduledOutcome | EventStop;
export type EventInput = ScheduledInput & { event: RunEvent };
export const isEventStop = (outcome: EventOutcome): outcome is EventStop => !outcome.used && "stop" in outcome;

/** Why nothing may be read for the event as this owner, before anything is; null: the record may be asked for. */
export function eventStop(ctx: Context, key: string) {
  return eventRefusal({
    admin: ctx.admin,
    can: (right) => { const [subject, verb] = right.split(":"); return hasWorkflowPermission(ctx.workflowPermissions, subject as WorkflowPermissionSubject, (verb ?? "read") as WorkflowPermissionAction); },
    moduleOn: (module) => organizationModuleOn(ctx.organization, module as Parameters<typeof organizationModuleOn>[1]),
  }, key);
}

export async function runEventMission(ctx: Context, input: EventInput, given: Partial<ScheduleDeps> = {}): Promise<EventOutcome> {
  const { event, ...mission } = input;
  const refused = eventStop(ctx, event.key);
  if (refused) return { used: false, ...refused };
  const read = eventReadTool(event);
  const person = { organizationId: ctx.organizationId, userId: ctx.user.id };
  // A real run is already the owner (the mission's own principal). Provkör is the person's own session: the record is read as
  // the assistant's tools read for that person, so opening it marks nothing as seen.
  const asOwner = <T>(work: () => Promise<T>) => (currentPrincipal() ? work() : runAsAi(person, work));
  const gone: EventStop = { used: false, stop: "record", reason: EVENT_RECORD_GONE_TEXT };
  // Maskinanalys (säkerhetsgranskningen 2026-11-24, G-01): an alarm goes to the AI only under the company's own choice.
  const needs = event.key === "machine_alarm" ? { needs: "machines" as const } : {};
  return runMissionWork<EventStop>(ctx, { ...mission, ...needs }, given, async ({ deps }) => {
    let answer: unknown = null;
    if (read) {
      try { answer = await asOwner(() => deps.runTool(read.tool, read.input)); }
      catch (error) {
        // The route's own no (the right, the record): nothing is told. Anything else is the run's to retry or report.
        if (error instanceof ToolError && (error.status === 403 || error.status === 404)) return gone;
        throw error;
      }
    }
    const record = eventRecord(event, answer);
    if (!record) return gone;
    const fetched = mission.material;
    const material = fetched && typeof fetched === "object" && !Array.isArray(fetched) ? { ...(fetched as Record<string, unknown>), händelse: record } : { underlag: fetched ?? null, händelse: record };
    return { material };
  });
}
