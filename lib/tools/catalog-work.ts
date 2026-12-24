import { z } from "zod";
import { ROUND_DURATION_MAX, SCHEDULE_FREQUENCIES } from "@/lib/workflow/form-schedule";
import { NOT_DONE_REASON_MAX, NOT_DONE_REASON_MIN } from "@/lib/workflow/round-outcome";
import { ROUND_FILTERS } from "@/lib/workflow/round-list";
import { TIME_CORRECTION_REASON_MAX } from "@/lib/workflow/time-correction";

// Jobben, tiden, bokningarna och driftronderna i verktygskatalogen (#62 etapp 5, 2026-12-09): starta och pausa tid,
// återöppna och ta bort ett jobb, ta bort en tidpost, ändra en bokning och planera, starta och ta bort driftronder – i samma form
// som lib/tools/catalog.ts och utspridda i TOOL_CATALOG där. Varje verktyg kör appens egen route i personens session
// (lib/tools/registry-work.ts). Färdigställa och signera är aldrig verktyg. Ta ett gruppjobb, dela ut det och projekttimern görs
// av en person i appen (routerna säger nej till nycklar och agenter) och finns därför inte här.

const id = z.string().trim().min(1).max(100);
const day = z.iso.date();
const text = (max: number) => z.string().trim().max(max);
const scheduleId = id.describe("Id för driftronden (från list_rounds).");
const roundRule = {
  frequency: z.enum(SCHEDULE_FREQUENCIES).optional().describe("DAILY varje dag, WEEKLY varje vecka eller MONTHLY varje månad (förval DAILY)."),
  interval: z.number().int().min(1).max(366).optional().describe("Var N:e dag, vecka eller månad (förval 1)."),
  weekdays: z.array(z.number().int().min(1).max(7).describe("Veckodag 1 (måndag) till 7 (söndag).")).max(7).optional().describe("Varje vecka: veckodagarna; tom = startdagens veckodag."),
  endDate: z.union([z.literal(""), day]).optional().describe("Sista dagen, ÅÅÅÅ-MM-DD; \"\" = tills vidare."),
  time: z.string().trim().max(5).refine((value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value), "Ange klockslaget som TT:MM.").optional().describe("Klockslag, TT:MM."),
  durationMinutes: z.number().int().min(1).max(ROUND_DURATION_MAX).optional().describe("Beräknad tid i minuter."),
  anyDay: z.boolean().optional().describe("Varje vecka: någon dag under veckan i stället för en bestämd veckodag."),
};

export const WORK_TOOL_CATALOG = {
  // ---------- jobben ----------
  start_task_timer: { title: "Starta tid", effect: "update", apiScope: "time:write",
    description: "Starta användarens egen tid på en arbetsorder eller en uppgift i en arbetsorder (tiden räknas på arbetsordern), som Starta tid i Workflow: riskbedömningssteget, nivån och en vilande underhållsorder spärrar som där. Annan pågående tid för personen pausas. Kollegors tid påverkas inte. Kräver rätten att redigera uppgiften.",
    input: z.object({ taskId: id }) },
  stop_task_timer: { title: "Pausa tid", effect: "update", apiScope: "time:write",
    description: "Pausa användarens egen pågående tid på en uppgift, som Pausa i Workflow. Tiden sparas som en tidpost. Kollegors tid påverkas inte.",
    input: z.object({ taskId: id }) },
  reopen_task: { title: "Återöppna uppgift", effect: "update", apiScope: "tasks:write",
    description: "Återöppna en färdigställd arbetsorder, uppgift eller ett protokoll så att den kan ändras igen: status Behöver åtgärdas, och godkännandet nollställs. En slutförd kontroll (KFID) återöppnas aldrig; den fortsätts med Spara som i Workflow. Kräver rätten att återöppna uppgiften.",
    input: z.object({ taskId: id }) },
  delete_task: { title: "Ta bort uppgift", effect: "delete", apiScope: "delete",
    description: "Ta bort en arbetsorder (med uppgifterna i den), en uppgift eller ett protokoll. Ett signerat eller färdigställt protokoll tas aldrig bort, inte heller tid i en inskickad eller attesterad period; en öppen arbetsorder från en underhållsplan sätts till Utgår i stället (cancel_task). Kräver rätten att ta bort kontroller och att redigera uppgiften. Finns bara med serverlagring.",
    input: z.object({ taskId: id }) },

  // ---------- tiden och bokningarna ----------
  correct_time_entry: { title: "Rätta egen tidpost", effect: "update", apiScope: "time:write",
    description: "Rätta start och slut för en avslutad egen tidpost från list_time_entries. Ange orsaken. Arbetsorder, anteckning och tidstyp behålls.",
    input: z.object({ timeEntryId: id.describe("Id för din egen tidpost från list_time_entries."), startedAt: z.iso.datetime(), endedAt: z.iso.datetime(), reason: text(TIME_CORRECTION_REASON_MAX).min(1) }).strict() },
  create_deviation: { title: "Rapportera avvikelse", effect: "create", apiScope: "tasks:write",
    description: "Rapportera en öppen avvikelse i avvikelseloggen. Personen avgör kategori. Tillbud och olycksfall rapporteras i appen.",
    input: z.object({ title: text(200).min(1), description: text(4000).min(1), category: z.enum(["ROUTINE", "IMMEDIATE"]).describe("Personens val, ROUTINE för rutinöversyn eller IMMEDIATE för omedelbar åtgärd.") }).strict() },
  delete_time_entry: { title: "Ta bort tidpost", effect: "delete", apiScope: "delete",
    description: "Ta bort en tidpost (id från list_time_entries). Ändringen sparas i tidpostens historik med orsaken; tid i en inskickad eller attesterad period tas inte bort. En annans tidpost, eller tid på en avslutad uppgift, kräver en orsak.",
    input: z.object({ timeEntryId: id.describe("Id för tidposten (från list_time_entries)."), reason: text(TIME_CORRECTION_REASON_MAX).optional().describe("Varför tidposten tas bort.") }) },
  update_planned_activity: { title: "Ändra planering", effect: "update", apiScope: "planning:write",
    description: "Ändra en befintlig bokning i Planering: rubrik, beskrivning, start och slut (ISO-tid), slag, ansvarig eller ställa in den (status CANCELED). Fält som utelämnas behålls, också övriga bokade personer. Samma regler som i kalendern: projektets tidsram, nivån och vem som får boka andra. Kräver rätten att planera.",
    input: z.object({ activityId: id, title: z.string().trim().min(1).max(200).optional().describe("Ny rubrik."), description: text(2000).optional().describe("Beskrivning."),
      startsAt: z.iso.datetime().optional().describe("Start, ÅÅÅÅ-MM-DDTHH:MM:SSZ."), endsAt: z.iso.datetime().optional().describe("Slut, ÅÅÅÅ-MM-DDTHH:MM:SSZ."),
      kind: z.enum(["TASK", "MEETING", "DEADLINE"]).optional().describe("TASK arbete, MEETING möte, DEADLINE milstolpe."), status: z.enum(["PLANNED", "CANCELED"]).optional().describe("PLANNED planerad eller CANCELED inställd."),
      assignedToUserId: id.optional().describe("Id för ansvarig person; ersätter den första bokade personen.") }) },

  // ---------- driftronder ----------
  list_rounds: { title: "Driftronder", effect: "read", apiScope: "tasks:read",
    description: "Lista företagets driftronder som användaren får läsa, 10 per sida: id, namn, formulär, ansvarig, regeln i ord (ruleText), aktiv eller pausad, och läget (dagens tillfälle, nästa dag, missade, ej utförda och öppna brister). filter: attention (behöver åtgärd), today (i dag), missed (missade), paused (pausade) eller all (förval). scope mine: bara egna. id används i update_round, start_round och mark_round_not_done. Finns bara med serverlagring.",
    input: z.object({ query: text(100).optional().describe("Sökord i rondens namn eller formulär."), filter: z.enum(ROUND_FILTERS).optional().describe("attention, today, missed, paused eller all."),
      scope: z.enum(["mine", "all"]).optional().describe("mine egna eller all alla (förval)."), page: z.number().int().min(1).max(500).optional().describe("Sidnummer, börjar på 1.") }) },
  create_round: { title: "Skapa driftrond", effect: "create", apiScope: "tasks:write",
    description: "Planera en driftrond: ett publicerat formulär (templateId från list_task_types), ett namn, hur ofta (varje dag, vecka eller månad, var N:e, veckodagar, klockslag, beräknad tid), från vilken dag och ansvarig. Ronden får sin arbetsorder när ett tillfälle startas (start_round). Samma regler som i Workflow för vem som får planera ronder åt andra. Kräver modulen Driftronder.",
    input: z.object({ title: z.string().trim().min(1).max(200).describe("Rondens namn."), templateId: id.describe("Id för formuläret (från list_task_types)."), startDate: day.describe("Första dagen, ÅÅÅÅ-MM-DD."),
      assignedToUserId: id.optional(), active: z.boolean().optional().describe("false skapar ronden pausad."), ...roundRule }) },
  update_round: { title: "Ändra driftrond", effect: "update", apiScope: "tasks:write",
    description: "Ändra en driftrond: namn, formulär, hur ofta, start- och slutdag, klockslag, beräknad tid, ansvarig, eller pausa den (active false) och slå på den igen. Fält som utelämnas behålls. Pausade dagar räknas aldrig som missade. Kräver rätten att planera ronden.",
    input: z.object({ scheduleId, title: z.string().trim().min(1).max(200).optional().describe("Nytt namn."), templateId: id.optional().describe("Id för formuläret (från list_task_types)."),
      startDate: day.optional().describe("Första dagen, ÅÅÅÅ-MM-DD."), assignedToUserId: id.nullable().optional().describe("Id för ansvarig person; null tar bort."), active: z.boolean().optional().describe("false pausar ronden, true slår på den."), ...roundRule }) },
  start_round: { title: "Starta driftrond", effect: "create", apiScope: "tasks:write",
    description: "Starta ett tillfälle av en driftrond (occurrence = dagen): tillfället får sin arbetsorder – den som håller dagen, annars skapas en nu. Svaret har arbetsorderns id och länken till ronden. Själva ronden fylls i av en person. Kräver rätten att starta ronden.",
    input: z.object({ scheduleId, occurrence: day.describe("Tillfällets dag, ÅÅÅÅ-MM-DD.") }) },
  mark_round_not_done: { title: "Ej utfört på driftrond", effect: "update", apiScope: "tasks:write",
    description: `Registrera att ett tillfälle av en driftrond inte blir utfört, med en kort anledning (${NOT_DONE_REASON_MIN}–${NOT_DONE_REASON_MAX} tecken). Tillfället räknas inte som missat, och ronden ansvariga ser anledningen. Kräver rätten att starta ronden.`,
    input: z.object({ scheduleId, occurrence: day.describe("Tillfällets dag, ÅÅÅÅ-MM-DD."), reason: z.string().trim().min(NOT_DONE_REASON_MIN).max(NOT_DONE_REASON_MAX).describe("Varför tillfället inte blir utfört.") }) },
  delete_round: { title: "Ta bort driftrond", effect: "delete", apiScope: "delete",
    description: "Ta bort en driftrond. Dess protokoll och arbetsordrar finns kvar med sin historik. Kräver rätten att planera ronden.",
    input: z.object({ scheduleId }) },
} as const;
