import { z } from "zod";
import { WORK_ITEM_FILTERS } from "@/lib/workflow/work-items";
import { TASK_STATISTICS_TYPES } from "@/lib/workflow/task-statistics";
import { DEVIATION_TYPE_FILTERS } from "@/lib/self-inspection/model";
import { TIME_GROUPS, WORK_GROUPS } from "@/lib/tools/aggregate";

// Räkneverktygen (#62 etapp 4, 2026-12-09: "gör alla i ett svep", alternativ A i förstudien om programmatiskt verktygsanrop):
// counts and sums made on the server over every row the person may read, instead of the model reading a list cut at 12 rows and
// guessing the rest. All read; each runs the app's own route in the person's session (lib/tools/registry-aggregate.ts), so the
// counts follow exactly the same tenant, permission and module checks as Workflow's own lists. Spread into TOOL_CATALOG.

const day = z.iso.date();
const scope = z.enum(["mine", "all"]).optional().describe("mine (förval): bara egna. all: allt personen får läsa i Workflow (listan Alla, Teamet).");

export const AGGREGATE_TOOL_CATALOG = {
  count_work: { title: "Räkna uppgifter", effect: "read", apiScope: "tasks:read",
    description: "Räkna arbetsordrar och uppgifter som de står i Workflows listor just nu och gruppera dem: per status, kund, ansvarig, projekt, typ, plats, prioritet eller vecka/månad för klart senast. Räknar alla rader (upp till 2 000), inte bara en sida. Svaret har total, late (förfallna), groups (största först, högst 20) och rest. filter som listorna: open (förval), active, planned, action, blocked, overdue, late_start, done, cancelled eller all.",
    input: z.object({
      filter: z.enum(WORK_ITEM_FILTERS).optional().describe("Urval som i listorna: open (förval), active, planned, action, blocked, overdue, late_start, done, cancelled eller all."),
      scope,
      kind: z.enum(["WORK_ORDER", "TASK"]).optional().describe("WORK_ORDER bara arbetsordrar, TASK bara uppgifter och protokoll; utelämnat båda."),
      origin: z.enum(["rounds", "other"]).optional().describe("rounds bara rondordrar, other alla utom rondordrar."),
      groupBy: z.enum(WORK_GROUPS).optional().describe("Gruppering: status (förval), customer, responsible, project, kind, place, priority, due_week eller due_month."),
      query: z.string().trim().max(100).optional().describe("Sökord i rubrik, projekt, kund eller ansvarig."),
      dueFrom: day.optional().describe("Bara uppgifter med klart senast från och med den dagen, ÅÅÅÅ-MM-DD."),
      dueTo: day.optional().describe("Bara uppgifter med klart senast till och med den dagen, ÅÅÅÅ-MM-DD."),
      completedFrom: day.optional().describe("För färdigställda uppgifter: bara de som blev klara från och med den dagen, ÅÅÅÅ-MM-DD."),
    }) },
  count_work_period: { title: "Skapat och klart per period", effect: "read", apiScope: "tasks:read",
    description: "Hur många arbetsordrar, uppgifter i arbetsordrar och rondtillfällen som skapades, blev klara och utgick under en period, per dag, vecka eller månad, och (för den som får se Teamet) per utförare. Samma räkning som Översikt → Statistik. Utan datum de senaste 30 dagarna. scope all kräver att personen får se Teamet.",
    input: z.object({
      from: day.optional().describe("Periodens första dag, ÅÅÅÅ-MM-DD."),
      to: day.optional().describe("Periodens sista dag, ÅÅÅÅ-MM-DD."),
      bucket: z.enum(["auto", "day", "week", "month"]).optional().describe("Indelning: day, week, month eller auto (förval, efter periodens längd)."),
      type: z.enum(TASK_STATISTICS_TYPES).optional().describe("ALL (förval), WORK_ORDER, TASK, ROUND eller en uppgiftstyp: KFID, RISK_ASSESSMENT, FORM."),
      scope,
    }) },
  count_time: { title: "Summera tid", effect: "read", apiScope: "time:read",
    description: "Summera rapporterad tid i timmar under en period och gruppera den per person, projekt, arbetsorder, tidstyp, dag, vecka eller månad. Utan datum de senaste 30 dagarna. scope mine: egen tid; all: teamets tid, bara för den som får se Teamet. Svaret har totalHours, entries, running (pågående timers som inte räknas) och groups (största först, högst 20).",
    input: z.object({
      from: day.optional().describe("Periodens första dag, ÅÅÅÅ-MM-DD."),
      to: day.optional().describe("Periodens sista dag, ÅÅÅÅ-MM-DD."),
      groupBy: z.enum(TIME_GROUPS).optional().describe("Gruppering: project (förval), person, work_order, time_type, day, week eller month."),
      scope,
      projectId: z.string().min(1).max(100).optional().describe("Bara tid i det projektet."),
    }) },
  count_deviations: { title: "Räkna avvikelser", effect: "read", apiScope: "tasks:read",
    description: "Räkna avvikelser, tillbud och förbättringar i avvikelseloggen som personen får läsa: öppna, förfallna och alla, och per typ. Bara antal, inga texter. Tillbud och olycksfall räknas bara för den som får se dem.",
    input: z.object({
      scope,
      type: z.enum(DEVIATION_TYPE_FILTERS).optional().describe("En typ, eller any (förval) för alla."),
      query: z.string().trim().max(100).optional().describe("Sökord i nummer, rubrik, text, åtgärd eller ansvarig."),
    }) },
} as const;
