import { z } from "zod";
import { CRITICALITIES, MAINTENANCE_CAUSES, MAINTENANCE_PRIORITIES, MAINTENANCE_TYPES, MARKING_MAX_LENGTH } from "@/lib/workflow/maintenance";
import { PART_STATUSES, STORE_LOCATION_KINDS } from "@/lib/maintenance/model";
import { PLACE_LEVELS } from "@/lib/maintenance/place-model";
import { INTERVAL_MODES, PLAN_CHECKLIST_MAX, PLAN_CHECKLIST_TEXT_MAX, PLAN_UNITS } from "@/lib/maintenance/plan-model";
import { STORE_FILTERS } from "@/lib/maintenance/store-list";

// Underhåll i verktygskatalogen (#62 etapp 5, 2026-12-09): maskiner och delar, Underhålls platser, underhållsposter,
// felanmälan, underhållsplaner och deras arbetsordrar, förrådet och reservdelarna – i samma form som lib/tools/catalog.ts och
// utspridda i TOOL_CATALOG där. Varje verktyg kör Underhålls egen route (app/api/maintenance) i personens session
// (lib/tools/registry-maintenance.ts), så rättigheterna, Cloud och modulen är routens. Workflow AI och agenter föreslår bara
// ändringarna; personen trycker Godkänn. Inget verktyg kvitterar ett larm, sätter en underhållspost till Klar, färdigställer
// en arbetsorder, inventerar förrådet eller sätter priser.

const id = z.string().trim().min(1).max(100);
const day = z.iso.date();
const instant = z.iso.datetime();
const text = (max: number) => z.string().trim().max(max);
const quantity = z.number().positive().max(1_000_000);

const facts = {
  type: z.union([z.literal(""), z.enum(MAINTENANCE_TYPES)]).optional().describe("Typ av underhåll: PREVENTIVE förebyggande, CORRECTIVE avhjälpande, CONDITION tillståndsbaserat, IMPROVEMENT förbättring; \"\" ingen."),
  priority: z.union([z.literal(""), z.enum(MAINTENANCE_PRIORITIES)]).optional().describe("Prioritet: URGENT akut, HIGH hög, NORMAL normal, LOW låg; \"\" ingen."),
  criticality: z.union([z.literal(""), z.enum(CRITICALITIES)]).optional().describe("Kritikalitet A, B eller C; \"\" ingen."),
  marking: text(MARKING_MAX_LENGTH).optional().describe("Märkning på plats, till exempel E12."),
  fault: text(2000).optional().describe("Felet eller vad som ska göras."),
  cause: z.union([z.literal(""), z.enum(MAINTENANCE_CAUSES)]).optional().describe("Orsak: WEAR slitage, HANDLING handhavande, EXTERNAL yttre påverkan, INSTALLATION montage, UNKNOWN okänd, OTHER annan; \"\" ingen."),
  causeNote: text(500).optional().describe("Några ord om orsaken."),
  reportedAt: instant.nullable().optional().describe("När felet anmäldes, ÅÅÅÅ-MM-DDTHH:MM:SSZ; null tar bort."),
  stoppedAt: instant.nullable().optional().describe("När maskinen stannade (Ur drift), ÅÅÅÅ-MM-DDTHH:MM:SSZ; null tar bort."),
  restoredAt: instant.nullable().optional().describe("När maskinen var i drift igen (Åter i drift), ÅÅÅÅ-MM-DDTHH:MM:SSZ; null tar bort."),
};
const plan = {
  name: z.string().trim().min(1).max(120).describe("Vad som ska göras, till exempel Byt filter."),
  description: text(2000).optional().describe("Instruktionen till den som gör det."),
  unit: z.enum(PLAN_UNITS).describe("Intervallets enhet: DAY dagar, WEEK veckor, MONTH månader, RUN_HOURS drifttimmar."),
  every: z.number().int().min(1).max(1_000_000).describe("Hur ofta, i intervallets enhet (till exempel 6 för var sjätte månad)."),
  startDate: day.describe("Första dagen, ÅÅÅÅ-MM-DD."),
  firstRunHours: z.number().min(0).max(10_000_000).optional().describe("Bara drifttimmar: drifttimmarna för första arbetsordern; utelämnad = maskinens timmar nu plus intervallet."),
  assignedToUserId: id.optional().describe("Id för personen som får planens arbetsordrar."),
  estimatedMinutes: z.number().int().min(0).max(100_000).optional().describe("Beräknad tid i minuter."),
  isActive: z.boolean().optional().describe("false pausar planen, true gör den aktiv."),
  checklist: z.array(text(PLAN_CHECKLIST_TEXT_MAX).describe("En punkt i checklistan.")).max(PLAN_CHECKLIST_MAX).optional().describe(`Checklistan, högst ${PLAN_CHECKLIST_MAX} punkter; ersätter hela listan.`),
  roundScheduleId: id.optional().describe("Id för driftronden som tillfällena görs i (från list_rounds); utelämnad = en arbetsorder per tillfälle."),
  intervalMode: z.enum(INTERVAL_MODES).optional().describe("FIXED fast schema eller FROM_DONE räkna från senast utförda (förval)."),
};
const removeTool = (title: string, description: string, input: z.ZodObject) => ({ title, effect: "delete" as const, apiScope: "delete", description, input });

export const MAINTENANCE_TOOL_CATALOG = {
  // ---------- läsa ----------
  list_maintenance_places: { title: "Underhålls platser", effect: "read", apiScope: "tasks:read",
    description: "Lista Underhålls platser (ort, anläggning, område, avdelning) med id, nivå, vägen i trädet och anteckningar, för att välja var en maskin står (create_maintenance_part) eller ändra en plats. query söker på namn. Kräver Underhåll – läsa. Finns bara med serverlagring.",
    input: z.object({ query: text(100).optional().describe("Sökord i platsens namn."), limit: z.number().int().min(1).max(200).optional().describe("Högst så många platser, 1–200 (förval 100).") }) },
  get_maintenance_item: { title: "Hämta underhållspost", effect: "read", apiScope: "tasks:read",
    description: "Hämta en underhållspost på en maskin: typ, prioritet, kritikalitet, fel, orsak, tider (felanmäld, ur drift, åter i drift), status, arbetsordern som håller den, vad som ska göras (checklistan) och uttagen ur förrådet (withdrawals; id används i return_spare_part). maintenanceItemId kommer från get_maintenance_part (history). Kräver Underhåll – läsa, eller läsrätt på arbetsordern som håller posten.",
    input: z.object({ maintenanceItemId: id.describe("Id för underhållsposten (från get_maintenance_part).") }) },
  list_store_items: { title: "Förrådet", effect: "read", apiScope: "tasks:read",
    description: "Sök bland förrådets artiklar på benämning, artikelnummer, leverantör, hyllplats eller eget nummer: id, eget nummer, enhet, saldo per förrådsplats, totalt saldo, lägsta saldo och om saldot är lågt. Svaret har också förrådsplatserna (id, namn, slag, aktiv). filter: all (förval), low (under lägsta saldo) eller out (slut). 25 per sida. Kräver Underhåll – läsa. Finns bara med serverlagring.",
    input: z.object({ query: text(100).optional().describe("Sökord."), filter: z.enum(STORE_FILTERS).optional().describe("all, low eller out."), page: z.number().int().min(1).max(400).optional().describe("Sidnummer, börjar på 1.") }) },

  // ---------- maskiner och delar ----------
  create_maintenance_part: { title: "Skapa maskin eller del", effect: "create", apiScope: "tasks:write",
    description: "Lägg till en maskin i Underhåll (utan parentId), eller en komponent eller del under en annan del (parentId). En maskin kan stå på en plats i Underhåll (placeId från list_maintenance_places) och ägas av en kund (customerId); en del följer sin maskin. Kräver Underhåll – redigera.",
    input: z.object({ name: z.string().trim().min(1).max(120).describe("Maskinens eller delens namn."), parentId: id.optional().describe("Id för delen den sitter i (från list_maintenance_parts); utelämnad = en ny maskin."),
      placeId: id.optional().describe("Bara en maskin: id för platsen i Underhåll (från list_maintenance_places)."), customerId: id.optional().describe("Bara en maskin: id för kunden som äger den; utelämnad = företagets egen."),
      partType: text(80).optional().describe("Typ, till exempel Pump."), marking: text(MARKING_MAX_LENGTH).optional().describe("Märkning på plats, till exempel P12."),
      status: z.enum(PART_STATUSES).optional().describe("IN_SERVICE i drift (förval), SERVICE_SOON service snart, OUT_OF_SERVICE ur drift, DECOMMISSIONED avvecklad."),
      notes: text(2000).optional().describe("Anteckningar."), runHours: z.number().min(0).max(10_000_000).optional().describe("Drifttimmar nu.") }) },
  update_maintenance_part: { title: "Ändra maskin eller del", effect: "update", apiScope: "tasks:write",
    description: "Ändra en maskin eller del i Underhåll: namn, typ, märkning, driftstatus (DECOMMISSIONED avvecklar den), anteckningar, drifttimmar och – för en maskin – platsen. Fält som utelämnas behålls. Drifttimmar som sänks flyttar planerna på drifttimmar lika mycket. Kräver Underhåll – redigera.",
    input: z.object({ partId: id, name: z.string().trim().min(1).max(120).optional().describe("Nytt namn."), partType: text(80).optional().describe("Typ."), marking: text(MARKING_MAX_LENGTH).optional().describe("Märkning på plats."),
      status: z.enum(PART_STATUSES).optional().describe("IN_SERVICE i drift, SERVICE_SOON service snart, OUT_OF_SERVICE ur drift, DECOMMISSIONED avvecklad."), notes: text(2000).optional().describe("Anteckningar."),
      runHours: z.number().min(0).max(10_000_000).optional().describe("Drifttimmar nu."), placeId: id.nullable().optional().describe("Bara en maskin: id för platsen i Underhåll; null = utan plats.") }) },
  link_spare_part: { title: "Koppla reservdel till maskin", effect: "create", apiScope: "tasks:write",
    description: "Koppla en förrådsartikel (storeItemId från list_store_items) som reservdel till en maskin eller del, med hur många som brukar gå åt. Finns kopplingen redan ändras antalet. Kräver Underhåll – redigera.",
    input: z.object({ partId: id, storeItemId: id.describe("Id för förrådsartikeln (från list_store_items)."), quantity: quantity.optional().describe("Hur många som brukar gå åt (förval 1).") }) },

  // ---------- Underhålls platser ----------
  create_maintenance_place: { title: "Skapa plats i Underhåll", effect: "create", apiScope: "tasks:write",
    description: "Lägg till en plats i Underhålls platsträd: ort, anläggning (förval överst), område eller avdelning, valfritt under en annan plats (parentId från list_maintenance_places; en plats ligger alltid på en lägre nivå än den ovanför). Inte kundregistrets platser (det är create_place). Kräver Underhåll – redigera.",
    input: z.object({ name: z.string().trim().min(1).max(120).describe("Platsens namn."), parentId: id.optional().describe("Id för platsen ovanför (från list_maintenance_places)."),
      level: z.enum(PLACE_LEVELS).optional().describe("CITY ort, SITE anläggning, AREA område, DEPARTMENT avdelning."), notes: text(2000).optional().describe("Anteckningar.") }) },
  update_maintenance_place: { title: "Ändra plats i Underhåll", effect: "update", apiScope: "tasks:write",
    description: "Ändra en plats i Underhålls platsträd: namn, nivå eller anteckningar. Fält som utelämnas behålls. Kräver Underhåll – redigera.",
    input: z.object({ maintenancePlaceId: id.describe("Id för platsen (från list_maintenance_places)."), name: z.string().trim().min(1).max(120).optional().describe("Nytt namn."),
      level: z.enum(PLACE_LEVELS).optional().describe("CITY ort, SITE anläggning, AREA område, DEPARTMENT avdelning."), notes: text(2000).optional().describe("Anteckningar.") }) },

  // ---------- felanmälan och underhållsposter ----------
  report_machine_fault: { title: "Felanmäl maskin", effect: "create", apiScope: "tasks:write",
    description: "Felanmäl en maskin eller del: en avhjälpande underhållspost med felet, anmäld nu av personen, utan arbetsorder (den som har hand om maskinen skapar eller väljer arbetsordern). stopped true betyder att maskinen står: posten får Ur drift nu och maskinen driftstatus Ur drift. Kräver Underhåll – läsa.",
    input: z.object({ partId: id, fault: z.string().trim().min(1).max(2000).describe("Vad som är fel."), priority: z.union([z.literal(""), z.enum(MAINTENANCE_PRIORITIES)]).optional().describe("URGENT akut, HIGH hög, NORMAL normal, LOW låg."),
      stopped: z.boolean().optional().describe("true när maskinen står still.") }) },
  create_maintenance_item: { title: "Skapa underhållspost", effect: "create", apiScope: "tasks:write",
    description: "Lägg till en underhållspost på en maskin eller del: typ, prioritet, kritikalitet, fel, orsak och tider, valfritt på en arbetsorder (workOrderId) – annars ett utkast utan arbetsorder. Posten skapas öppen. Kräver Underhåll – redigera, eller rätten att ändra arbetsordern.",
    input: z.object({ partId: id, workOrderId: id.optional().describe("Id för arbetsordern som håller posten."), ...facts }) },
  update_maintenance_item: { title: "Ändra underhållspost", effect: "update", apiScope: "tasks:write",
    description: "Ändra en underhållspost: typ, prioritet, kritikalitet, märkning, fel, orsak, tiderna, vilken arbetsorder som håller den (workOrderId) och status OPEN (öppen) eller CANCELLED (utgår). Att sätta posten till Klar görs av en person i Workflow. Fält som utelämnas behålls. Kräver Underhåll – redigera, eller rätten att ändra arbetsordern.",
    input: z.object({ maintenanceItemId: id.describe("Id för underhållsposten (från get_maintenance_part)."), status: z.enum(["OPEN", "CANCELLED"]).optional().describe("OPEN öppen eller CANCELLED utgår."),
      workOrderId: id.nullable().optional().describe("Id för arbetsordern som ska hålla posten; null släpper den till ett utkast."), ...facts }) },

  // ---------- underhållsplaner och deras arbetsordrar ----------
  create_maintenance_plan: { title: "Skapa underhållsplan", effect: "create", apiScope: "tasks:write",
    description: "Lägg till en underhållsplan på en maskin eller del: vad som ska göras, intervall (dagar, veckor, månader eller drifttimmar), första dag, ansvarig, beräknad tid, checklista och valfritt driftronden tillfällena görs i. Planen gör sina arbetsordrar själv; de vilar till sin dag. Kräver Underhåll – redigera.",
    input: z.object({ partId: id, ...plan }) },
  update_maintenance_plan: { title: "Redigera underhållsplan", effect: "update", apiScope: "tasks:write",
    description: "Ändra en underhållsplan: namn, instruktion, intervall, start, ansvarig, beräknad tid, checklista, driftrond, fast schema eller räkna från senast utförda, eller pausa den (isActive false). De vilande arbetsordrarna följer med. Fält som utelämnas behålls; planen byter aldrig maskin. planId kommer från get_maintenance_part (plans). Kräver Underhåll – redigera.",
    input: z.object({ planId: id.describe("Id för underhållsplanen (från get_maintenance_part)."), ...plan, name: plan.name.optional(), unit: plan.unit.optional(), every: plan.every.optional(), startDate: plan.startDate.optional(),
      roundScheduleId: id.nullable().optional().describe("Id för driftronden tillfällena görs i (från list_rounds); null = en arbetsorder per tillfälle.") }) },
  activate_maintenance_order: { title: "Aktivera underhållets arbetsorder", effect: "update", apiScope: "tasks:write",
    description: "Aktivera en vilande arbetsorder från en underhållsplan före sin dag, så att den kan bokas och få tid. Dagen ändras inte. Ansvarig får en notis. workOrderId kommer från list_maintenance_due eller get_maintenance_part. Kräver Underhåll eller arbetsordrar – redigera.",
    input: z.object({ workOrderId: id }) },
  postpone_maintenance_order: { title: "Skjut upp underhåll", effect: "update", apiScope: "tasks:write",
    description: "Ge ett tillfälle av en underhållsplan en annan dag (i dag eller senare); planens följande tillfällen flyttar med. En planerad arbetsorder som flyttas fram vilar igen till sin nya dag. En stängd arbetsorder flyttas inte. Kräver Underhåll eller arbetsordrar – redigera.",
    input: z.object({ workOrderId: id, day: day.describe("Den nya dagen, ÅÅÅÅ-MM-DD.") }) },

  // ---------- förrådet ----------
  add_store_item: { title: "Lägg till förrådsartikel", effect: "create", apiScope: "tasks:write",
    description: "Lägg till en artikel i förrådet: en artikel ur företagets artiklar (articleId från search_articles; namn, enhet och nummer följer med) eller en egen med benämning och enhet. Den får nästa egna nummer i förrådets serie (storeId väljer förrådet; utelämnat = företagets första). Finns artikeln redan blir det ingen ny. Kräver Underhåll – redigera.",
    input: z.object({ articleId: id.optional(), name: text(200).optional().describe("Benämning på en egen artikel."), unit: text(20).optional().describe("Enhet, till exempel st (förval)."),
      articleNo: text(60).optional().describe("Artikelnummer."), supplierName: text(120).optional().describe("Leverantör."), shelfText: text(120).optional().describe("Hyllplats som text."),
      storeId: id.optional().describe("Id för förrådet vars nummerserie används (från list_store_items).") })
      .refine((value) => Boolean(value.articleId) !== Boolean(value.name), { message: "Ange en artikel ur artikelregistret (articleId) eller en benämning (name), inte båda.", path: ["name"] }) },
  update_store_item: { title: "Ändra förrådsartikel", effect: "update", apiScope: "tasks:write",
    description: "Ändra en förrådsartikel: lägsta saldo, hyllplats, artikelnummer, leverantör och – för en egen artikel – benämning och enhet. Det egna numret och priset ändras inte här. Fält som utelämnas behålls. Kräver Underhåll – redigera.",
    input: z.object({ storeItemId: id.describe("Id för förrådsartikeln (från list_store_items)."), minQuantity: z.number().min(0).max(1_000_000).nullable().optional().describe("Lägsta saldo; null tar bort."),
      shelfText: text(120).optional().describe("Hyllplats som text."), articleNo: text(60).optional().describe("Artikelnummer."), supplierName: text(120).optional().describe("Leverantör."),
      name: z.string().trim().min(1).max(200).optional().describe("Benämning (bara en egen artikel)."), unit: z.string().trim().min(1).max(20).optional().describe("Enhet (bara en egen artikel).") }) },
  create_store_location: { title: "Skapa förrådsplats", effect: "create", apiScope: "tasks:write",
    description: "Lägg till en förrådsplats: ett förråd eller en servicebil överst, eller ett skåp, en hylla eller en hyllplats under en annan plats (parentId från list_store_items). Kräver Underhåll – redigera.",
    input: z.object({ name: z.string().trim().min(1).max(80).describe("Platsens namn, till exempel Skåp 2."), parentId: id.optional().describe("Id för förrådsplatsen ovanför."),
      kind: z.enum(STORE_LOCATION_KINDS).optional().describe("Bara överst: STORE förråd (förval) eller VEHICLE servicebil.") }) },
  update_store_location: { title: "Ändra förrådsplats", effect: "update", apiScope: "tasks:write",
    description: "Byt namn på en förrådsplats, eller pausa den (isActive false) eller gör den aktiv igen. Fält som utelämnas behålls. Kräver Underhåll – redigera.",
    input: z.object({ locationId: id.describe("Id för förrådsplatsen (från list_store_items)."), name: z.string().trim().min(1).max(80).optional().describe("Nytt namn."), isActive: z.boolean().optional().describe("false pausar platsen.") }) },
  receive_store_item: { title: "Inleverans till förrådet", effect: "update", apiScope: "tasks:write",
    description: "Lägg in fler av en artikel på en förrådsplats (en levererad beställning, en hittad låda). Saldot ökar och förrådsloggen sparar vem och när. Kräver Underhåll – redigera.",
    input: z.object({ storeItemId: id.describe("Id för förrådsartikeln."), locationId: id.describe("Id för förrådsplatsen."), quantity: quantity.describe("Antal som läggs in."), note: text(300).optional().describe("Anteckning i förrådsloggen.") }) },
  withdraw_spare_part: { title: "Ta ut reservdel till arbetsorder", effect: "update", apiScope: "tasks:write",
    description: "Ta ut en reservdel ur förrådet till en öppen arbetsorder: saldot minskar direkt och arbetsordern får en materialrad. Utan locationId tas den från första platsen med tillräckligt saldo. Svaret har uttagets id, som return_spare_part lämnar tillbaka. Kräver rätten att ändra arbetsordern och att se förrådet.",
    input: z.object({ storeItemId: id.describe("Id för förrådsartikeln."), workOrderId: id, quantity: quantity.describe("Antal som tas ut."), locationId: id.optional().describe("Id för förrådsplatsen."),
      maintenanceItemId: id.optional().describe("Id för underhållsposten uttaget gäller."), note: text(300).optional().describe("Anteckning i förrådsloggen.") }) },
  return_spare_part: { title: "Lämna tillbaka uttag", effect: "update", apiScope: "tasks:write",
    description: "Lämna tillbaka ett uttag som gjordes av misstag: antalet går tillbaka till sin förrådsplats (en gång) och raden på arbetsordern tas bort, eller krediteras om den redan finns i ett fakturaunderlag. withdrawalId kommer från get_maintenance_item (withdrawals) eller withdraw_spare_part. Kräver rätten att ändra arbetsordern och att se förrådet.",
    input: z.object({ withdrawalId: id.describe("Id för uttaget.") }) },
  order_store_item: { title: "Beställ förrådsartikel", effect: "create", apiScope: "tasks:write",
    description: "Gör ett utkast till inköp av en förrådsartikel under Inköp. Utan antal föreslås upp till dubbla lägsta saldot. Utkastet beställs av en person i Workflow; inköpets egna regler gäller. Kräver Underhåll – läsa och Inköp.",
    input: z.object({ storeItemId: id.describe("Id för förrådsartikeln."), quantity: quantity.optional().describe("Antal att beställa.") }) },

  // ---------- ta bort (bara det som inget hänger på; annars avvecklas eller pausas det i Workflow) ----------
  delete_maintenance_part: removeTool("Ta bort maskin eller del",
    "Ta bort en maskin eller del som inget hänger på (inga delar under, inga underhållsposter, inga uttag, inga arbetsordrar). Annars svarar Workflow varför; avveckla den då med update_maintenance_part (status DECOMMISSIONED) så att historiken finns kvar. Kräver Underhåll – redigera.",
    z.object({ partId: id })),
  delete_maintenance_place: removeTool("Ta bort plats i Underhåll",
    "Ta bort en plats i Underhåll som inget står på (inga platser under och inga maskiner). Kräver Underhåll – redigera.",
    z.object({ maintenancePlaceId: id.describe("Id för platsen (från list_maintenance_places).") })),
  delete_maintenance_item: removeTool("Ta bort underhållspost",
    "Ta bort en underhållspost utan uttag ur förrådet. En post från ett maskinlarm eller en underhållsplan tas inte bort; sätt den till Utgår med update_maintenance_item. Kräver Underhåll – redigera, eller rätten att ändra arbetsordern.",
    z.object({ maintenanceItemId: id.describe("Id för underhållsposten.") })),
  delete_maintenance_plan: removeTool("Ta bort underhållsplan",
    "Ta bort en underhållsplan och dess orörda vilande arbetsordrar, bara så länge ingen av dem har historik. Annars pausar du planen med update_maintenance_plan (isActive false). Kräver Underhåll – redigera.",
    z.object({ planId: id.describe("Id för underhållsplanen.") })),
  delete_store_item: removeTool("Ta bort förrådsartikel",
    "Ta bort en förrådsartikel som aldrig har flyttats (ingen rad i förrådsloggen). Kräver Underhåll – redigera.",
    z.object({ storeItemId: id.describe("Id för förrådsartikeln.") })),
  delete_store_location: removeTool("Ta bort förrådsplats",
    "Ta bort en tom och oanvänd förrådsplats (inga platser under, inget saldo, ingen logg). Annars pausas den med update_store_location. Kräver Underhåll – redigera.",
    z.object({ locationId: id.describe("Id för förrådsplatsen.") })),
  unlink_spare_part: removeTool("Koppla bort reservdel",
    "Ta bort en reservdel från en maskin eller del. Artikeln och saldot i förrådet finns kvar. linkId kommer från get_maintenance_part (spareParts). Kräver Underhåll – redigera.",
    z.object({ linkId: id.describe("Id för kopplingen (från get_maintenance_part, spareParts).") })),
} as const;
