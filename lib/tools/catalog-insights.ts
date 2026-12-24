import { z } from "zod";
import { CHANGE_ENTITY_TYPES } from "@/lib/traceability/record-changes";
import { PROJECT_STATISTICS_LIST_FILTERS } from "@/lib/workflow/project-statistics";
import { TASK_STATISTICS_TYPES } from "@/lib/workflow/task-statistics";
import { PURCHASE_FILTERS } from "@/lib/purchases/model";
import { AI_NAME } from "@/lib/ai/assistant-name";

// Läsverktygen för det som saknades (#62 etapp 5, 2026-12-09: läsa är fritt): Min dag, kapaciteten, projekt- och
// uppgiftsstatistiken, projektportföljen, rondens uppföljningar, en posts ändringshistorik, inköpen, nyheterna och tavlorna – i
// samma form som lib/tools/catalog.ts och utspridda i TOOL_CATALOG där. Alla läser; varje verktyg kör appens egen route i
// personens session (lib/tools/registry-insights.ts), så personen ser exakt det hen får se i Workflow.

const id = z.string().trim().min(1).max(100);
const day = z.iso.date();
const text = (max: number) => z.string().trim().max(max);
const page = z.number().int().min(1).max(1000).optional().describe("Sidnummer, börjar på 1.");

export const INSIGHT_TOOL_CATALOG = {
  get_my_day: { title: "Min dag", effect: "read", apiScope: "tasks:read",
    description: "Hem för användaren: Gör detta nu (nästa uppgifter och ronder, med varför), Förfallet (egna förfallna uppgifter och missade ronder) och Mina avvikelser, var och en med de första raderna och länkar. Bara personens egna. Finns bara med serverlagring.",
    input: z.object({}) },
  get_planning_capacity: { title: "Kapacitet", effect: "read", apiScope: "planning:read",
    description: "Kapaciteten en vecka som under Planering › Kapacitet: per person bokade timmar mot tillgänglig tid (veckoarbetstiden minus frånvaro), överbokat, krockar med frånvaro och bokningar utan ansvarig. Den som får se Teamet får hela laget, andra bara sig själva. week är en dag i veckan (ÅÅÅÅ-MM-DD), förval i dag.",
    input: z.object({ week: day.optional().describe("En dag i veckan, ÅÅÅÅ-MM-DD.") }) },
  get_project_statistics: { title: "Projektstatistik", effect: "read", apiScope: "projects:read",
    description: "Projektstatistiken som på Översikt: startade och avslutade projekt per period, avslutade i tid, hur projekten fördelas på status, per ansvarig och en lista (10 per sida) med framsteg. filter: period (förval), ongoing, overdue eller closed. Utan datum det senaste året; högst fem år. Kräver att personen får se Teamet och läsa projekt.",
    input: z.object({ from: day.optional().describe("Första dagen, ÅÅÅÅ-MM-DD."), to: day.optional().describe("Sista dagen, ÅÅÅÅ-MM-DD."),
      filter: z.enum(PROJECT_STATISTICS_LIST_FILTERS).optional().describe("period, ongoing, overdue eller closed."), page }) },
  get_project_portfolio: { title: "Projektportföljen", effect: "read", apiScope: "projects:read",
    description: "Projektportföljen: per projekt kund, ansvarig, status, om tidsramen hålls, färdigt (procent och uppgifter), budget, offererat, bokat och rapporterat, hinder, försenade uppgifter, nästa milstolpe och slutdatum, samt listan över hinder och förseningar i alla projekt. Försenade först. state: ongoing (förval), closed eller all. Högst 50 projekt. Kräver Projekt – läsa.",
    input: z.object({ state: z.enum(["ongoing", "closed", "all"]).optional().describe("ongoing pågående, closed avslutade eller all.") }) },
  get_task_statistics: { title: "Uppgiftsstatistik", effect: "read", apiScope: "tasks:read",
    description: "Uppgiftsstatistiken som på Översikt: skapade och slutförda arbetsordrar, uppgifter i arbetsordrar och rondtillfällen per period, utgångna, företagets mål och en lista över periodens uppgifter (sidvis). type: ALL (förval), WORK_ORDER, TASK, ROUND, KFID, RISK_ASSESSMENT eller FORM. mine true: bara egna. Lagets siffror per person bara för den som får se Teamet. Utan datum det senaste året.",
    input: z.object({ from: day.optional().describe("Första dagen, ÅÅÅÅ-MM-DD."), to: day.optional().describe("Sista dagen, ÅÅÅÅ-MM-DD."), type: z.enum(TASK_STATISTICS_TYPES).optional().describe("ALL, WORK_ORDER, TASK, ROUND, KFID, RISK_ASSESSMENT eller FORM."),
      mine: z.boolean().optional().describe("true: bara användarens egna uppgifter."), page }) },
  list_round_follow_ups: { title: "Från ronden", effect: "read", apiScope: "tasks:read",
    description: "Arbetsordrarna som gjorts av en driftronds brister (Akut eller Planerad, öppen eller klar) på rondens arbetsorder, och hur många brister som åtgärdades på plats. workOrderId är rondens arbetsorder. Bara det personen får läsa. Kräver modulen Driftronder.",
    input: z.object({ workOrderId: id }) },
  list_record_changes: { title: "Ändringshistorik", effect: "read", apiScope: "tasks:read",
    description: `En posts ändringshistorik: vem som skapade, ändrade eller tog bort den, när, varifrån (till exempel via ${AI_NAME} eller API-nyckel) och vilka fält som ändrades från vad till vad, nyast först. recordType: TASK (arbetsorder eller uppgift), DEVIATION (avvikelse), MAINTENANCE_PLAN (underhållsplan) eller MACHINE (maskin). Bara för den som får läsa posten. after ger nästa sida (next i svaret).`,
    input: z.object({ recordType: z.enum(CHANGE_ENTITY_TYPES).describe("TASK, DEVIATION, MAINTENANCE_PLAN eller MACHINE."), recordId: id.describe("Id för posten."), after: id.optional().describe("next från förra sidan.") }) },
  list_purchases: { title: "Inköp", effect: "read", apiScope: "catalogue:read",
    description: "Lista företagets inköp sidvis, senast ändrade först: nummer, rubrik, status, leverantörer, antal rader och levererade, belopp, projekt och arbetsorder. filter: open (förval), draft, ordered, delivered eller all. query söker i rubrik, nummer och leverantör. Kräver rätten att lägga material på arbetsordrar eller offerter. Finns bara med serverlagring.",
    input: z.object({ query: text(100).optional().describe("Sökord."), filter: z.enum(PURCHASE_FILTERS).optional().describe("open, draft, ordered, delivered eller all."), page }) },
  list_news: { title: "Nyheter", effect: "read", apiScope: "tasks:read",
    description: "Företagets interna nyheter, nyaste först, fästa överst: rubrik, text, status, författare och publiceringsdag. filter draft visar utkasten (bara för admin). query söker i rubrik och text.",
    input: z.object({ filter: z.enum(["published", "draft"]).optional().describe("published publicerade (förval) eller draft utkast."), query: text(100).optional().describe("Sökord.") }) },
  list_boards: { title: "Tavlor", effect: "read", apiScope: "tasks:read",
    description: "Lista företagets tavlor (Tavlor och skärmar): namn, beskrivning, antal kort, om och när den publicerades och vem som ändrade den senast. Den som inte får redigera tavlor ser bara de publicerade. Finns bara med serverlagring.",
    input: z.object({}) },
} as const;
