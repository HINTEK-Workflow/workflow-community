import { NextResponse } from "next/server";
import { z } from "zod";
import { body, checkOrigin, context, failure, requireCloudWriteAccess, requireModule } from "@/lib/kfid/server";
import { remove } from "@/lib/kfid/storage";
import { partCost, placeCost } from "@/lib/maintenance/cost-server";
import { createPlace, deletePlace, placesOf, updatePlace } from "@/lib/maintenance/place-server";
import { prisma } from "@/lib/db";
import { partMachineEvents, partMachineKeyFigures } from "@/lib/maintenance/machine-server";
import { parseKeyFigurePeriod } from "@/lib/machine/key-figures-server";
import { maintenanceAccess } from "@/lib/maintenance/model";
import { machineAlarmsOverview } from "@/lib/maintenance/machine-alarms-server";
import { activateOrder, createPlan, deletePlan, listAllPlans, listPlans, planFormData, planRemovalCheck, partPlansChanged, planItemChanged, planningMaintenance, postponeOrder, updatePlan } from "@/lib/maintenance/plan-server";
import { answerArticles, workOrderArticles } from "@/lib/maintenance/plan-articles-server";
import { FOLLOW_UP_PAGE, HISTORY_PAGE, PLAN_LIST_PAGE } from "@/lib/maintenance/plan-list";
import { pageRequest } from "@/lib/paged-list";
import { followUpRows, partHistory, planFollowUpOf } from "@/lib/maintenance/follow-up-server";
import { deleteImageMap, imageMapOf, imageMapOwnerOf, imageMapOwnerSchema, saveImageMap } from "@/lib/maintenance/image-map-server";
import { saveCompanySymbols } from "@/lib/maintenance/map-symbols-server";
import {
  callerOf, createItem, createPart, createPartFromTemplate, deleteItem, deletePart, getItem, getPart, itemsOfWorkOrder, jobPartCard, listParts, ownerChoices, partRemovalCheck, removeImage, reportFault, setMainImage, updateItem, updatePart,
} from "@/lib/maintenance/server";
import {
  addStoreItem, assignStoreNumber, count, createLocation, deleteLocation, deleteStoreItem, getStore, linkSparePart, orderItem, receive, returnWithdrawal, storeArticleCard, storeChoices, storeLog, storeRemovalCheck, storePlaceCard, unlinkSparePart, updateLocation, updateStoreItem, withdraw,
} from "@/lib/maintenance/store-server";
import { STORE_LOG_PAGE, STORE_PAGE } from "@/lib/maintenance/store-list";

export const dynamic = "force-dynamic";

/**
 * Underhåll (2026-10-30): the two trees, the store and the maintenance items. GET ?part=tree (the places, the equipment and the
 * owners to choose), ?part=detail&id= (one part), ?part=place_cost&id= (a place's sum; all and none too), ?part=store_place&id= and
 * ?part=store_article&id= (the store's cards), ?part=events&id=&page= and ?part=kpi&id=&days= (the machine connection
 * for the part and below), ?part=cost&id=, ?part=store (&q= &low=1), ?part=log&itemId=, ?part=item&id=, ?part=work_order&id=
 * (the items a work order holds), ?part=plans&id= (the part's maintenance plans), ?part=planning&from=&to= (the plans' work orders
 * for Planering → Kalender), ?part=image_map&scope=&id= (Bildkarta). POST changes; every call checks the session, the company, the rights (lib/maintenance/),
 * Cloud write access and Origin. Cloud only.
 */
const noStore = { "Cache-Control": "private, no-store" };
const id = z.string().trim().min(1).max(100);

export async function GET(request: Request) {
  try {
    const ctx = await context();
    const caller = callerOf(ctx);
    const url = new URL(request.url);
    const param = (key: string) => id.parse(url.searchParams.get(key) ?? "");
    const json = (value: unknown) => NextResponse.json(value, { headers: noStore });
    switch (url.searchParams.get("part")) {
      case "tree": { const tree = await listParts(caller); return json({ ...tree, places: await placesOf(prisma, caller.organizationId), owners: await ownerChoices(caller), canEdit: maintenanceAccess(caller).edit }); }
      case "detail": return json(await getPart(caller, param("id")));
      case "job_card": return json(await jobPartCard(caller, param("id")));
      case "events": return json(await partMachineEvents(caller, param("id"), Number(url.searchParams.get("page")) || 1));
      case "kpi": return json(await partMachineKeyFigures(caller, param("id"), parseKeyFigurePeriod(url.searchParams.get("days"))));
      case "cost": return json(await partCost(caller, param("id")));
      case "place_cost": return json(await placeCost(caller, param("id")));
      case "store_place": { const place = url.searchParams.get("id"); return json(await storePlaceCard(caller, place ? param("id") : null)); }
      case "store_article": return json(await storeArticleCard(caller, param("id")));
      // Visa fler (2026-12-05): &store= (a place and below) &filter=all|low|out &sort= &q= &cursor= – a page at a time with the counts.
      case "store": return json(await getStore(caller, { q: url.searchParams.get("q") ?? "", low: url.searchParams.get("low") === "1", filter: url.searchParams.get("filter"),
        sort: url.searchParams.get("sort"), store: url.searchParams.get("store") ? param("store") : null, page: pageRequest(url.searchParams, STORE_PAGE) }));
      // The articles to choose from in a plan's Förrådsartiklar (a select).
      case "store_choices": return json(await storeChoices(caller));
      // Uttag och händelser: &itemId= (an article) or &store= (a place and below) or neither (the whole store); &cursor=.
      case "log": return json(await storeLog(caller, { itemId: url.searchParams.get("itemId") ? param("itemId") : null, store: url.searchParams.get("store") ? param("store") : null, page: pageRequest(url.searchParams, STORE_LOG_PAGE) }));
      case "item": return json({ item: await getItem(caller, param("id")) });
      case "work_order": return json(await itemsOfWorkOrder(caller, param("id")));
      case "plans": return json(await listPlans(caller, param("id")));
      // Ny underhållsplan / Redigera underhållsplan as a page (release B, 2026-12-07): &id= the plan (edit), or &partId= the chosen part (new).
      case "plan_form": return json(await planFormData(caller, { id: url.searchParams.get("id") ? param("id") : null, partId: url.searchParams.get("partId") ? param("partId") : null }));
      // Intervall › Underhållsplaner (ärende #25): every plan of the company with its next job, searchable.
      // Visa fler (2026-12-05): &filter=all|active|paused &q= &cursor= – a page at a time with the chips' counts (lib/paged-list.ts).
      // Sortera (släpp C): &sort=due|updated|title, Närmaste datum when missing. Mina | Alla (2026-12-08): &scope=mine|all, Alla when missing.
      case "all_plans": return json(await listAllPlans(caller, { q: url.searchParams.get("q") ?? "", filter: url.searchParams.get("filter"), sort: url.searchParams.get("sort"), scope: url.searchParams.get("scope"), page: pageRequest(url.searchParams, PLAN_LIST_PAGE) }));
      // Förrådsartiklar (ärende #25): the plan's suggested articles on a work order and the answers so far.
      case "order_articles": return json(await workOrderArticles(caller, param("id")));
      case "planning": return json(await planningMaintenance(caller, url.searchParams.get("from") ?? "", url.searchParams.get("to") ?? ""));
      // Förfallet och i tid (2026-11-27): &scope=place&id= (a place, all or none) or &scope=part&id= (a part and below).
      case "follow_up": return json(await planFollowUpOf(caller, url.searchParams.get("scope") === "part" ? { partId: param("id") } : { placeChoice: param("id") }));
      // Visa fler (2026-12-05): Förfallet (&list=late) or De närmaste två veckorna (&list=soon), a page at a time (&cursor=).
      case "follow_up_rows": return json(await followUpRows(caller, url.searchParams.get("scope") === "part" ? { partId: param("id") } : { placeChoice: param("id") },
        url.searchParams.get("list") === "soon" ? "soon" : "late", pageRequest(url.searchParams, FOLLOW_UP_PAGE)));
      // Historik (2026-11-27): everything that happened on the part and below, newest first; a page at a time (&cursor=, 2026-12-05).
      case "history": return json(await partHistory(caller, param("id"), new Date(), pageRequest(url.searchParams, HISTORY_PAGE)));
      // Ta bort säger det före (2026-12-01): &kind=part|plan|location|store_item&id= gives null, blocked with the reason, or history (Avveckla/Pausa instead).
      case "removal": {
        const kind = url.searchParams.get("kind");
        if (kind === "part") return json(await partRemovalCheck(caller, param("id")));
        if (kind === "plan") return json(await planRemovalCheck(caller, param("id")));
        if (kind === "location" || kind === "store_item") return json(await storeRemovalCheck(caller, kind, param("id")));
        return NextResponse.json({ error: "Okänd begäran." }, { status: 400 });
      }
      // Maskinlarm (2026-11-21): the latest alarms, the ones still raised and the rules' open observations; &id= for one part and below.
      case "alarms": return json(await machineAlarmsOverview(caller, { partId: url.searchParams.get("id") ? param("id") : null, days: Number(url.searchParams.get("days")) || undefined }));
      // Bildkarta (2026-12-05): &scope=all, &scope=place&id= or &scope=part&id= – the node's map, else the nearest map above that draws it.
      case "image_map": return json(await imageMapOf(caller, imageMapOwnerOf(url.searchParams.get("scope"), url.searchParams.get("id"))));
      default: return NextResponse.json({ error: "Okänd begäran." }, { status: 400 });
    }
  } catch (error) {
    return failure(error);
  }
}

const quantity = z.union([z.string().max(20), z.number()]);
const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create_place"), place: z.unknown() }),
  z.object({ action: z.literal("update_place"), id, version: z.number().int().min(1), place: z.unknown() }),
  z.object({ action: z.literal("delete_place"), id }),
  z.object({ action: z.literal("create_part"), part: z.unknown() }),
  // Skapa från mall (2026-11-28): a machine with its suggested parts from a generic plant template (lib/maintenance/plant-templates.ts).
  z.object({ action: z.literal("create_from_template"), template: z.string().trim().min(1).max(60), part: z.unknown() }),
  z.object({ action: z.literal("update_part"), id, version: z.number().int().min(1), part: z.unknown() }),
  z.object({ action: z.literal("delete_part"), id }),
  z.object({ action: z.literal("main_image"), id }),
  z.object({ action: z.literal("delete_image"), id }),
  z.object({ action: z.literal("link_spare"), partId: id, article: z.unknown().optional(), itemId: id.optional(), quantity: quantity.optional() }),
  z.object({ action: z.literal("unlink_spare"), id }),
  z.object({ action: z.literal("create_location"), location: z.unknown() }),
  z.object({ action: z.literal("update_location"), id, location: z.unknown() }),
  z.object({ action: z.literal("delete_location"), id }),
  z.object({ action: z.literal("add_store_item"), article: z.unknown() }),
  z.object({ action: z.literal("update_store_item"), id, minQuantity: quantity.nullable().optional(), item: z.record(z.string(), z.unknown()).optional() }),
  z.object({ action: z.literal("assign_store_number"), id, storeId: id.nullable().optional() }),
  z.object({ action: z.literal("delete_store_item"), id }),
  z.object({ action: z.literal("receive"), move: z.unknown() }),
  z.object({ action: z.literal("count"), move: z.unknown() }),
  z.object({ action: z.literal("withdraw"), move: z.unknown() }),
  z.object({ action: z.literal("return"), id }),
  z.object({ action: z.literal("order"), id, quantity: quantity.optional() }),
  z.object({ action: z.literal("create_item"), item: z.unknown() }),
  z.object({ action: z.literal("update_item"), id, version: z.number().int().min(1), item: z.unknown() }),
  z.object({ action: z.literal("delete_item"), id }),
  z.object({ action: z.literal("report_fault"), report: z.unknown() }),
  z.object({ action: z.literal("create_plan"), plan: z.unknown() }),
  z.object({ action: z.literal("update_plan"), id, version: z.number().int().min(1), plan: z.unknown() }),
  z.object({ action: z.literal("delete_plan"), id }),
  z.object({ action: z.literal("activate_order"), id }),
  z.object({ action: z.literal("postpone_order"), id, day: z.string().trim().max(10) }),
  // Bildkarta (2026-12-05): the whole map on Spara (`version` null for a new one), and Börja om.
  z.object({ action: z.literal("save_image_map"), owner: imageMapOwnerSchema, version: z.number().int().min(1).nullable(), map: z.unknown() }),
  z.object({ action: z.literal("delete_image_map"), owner: imageMapOwnerSchema, version: z.number().int().min(1) }),
  // Egna symboler (2026-12-07): the company's whole list; the drawings are checked again in lib/maintenance/map-symbols.ts.
  z.object({ action: z.literal("save_map_symbols"), version: z.number().int().min(0), symbols: z.unknown() }),
  z.object({ action: z.literal("answer_articles"), workOrderId: id, answers: z.unknown() }),
]);

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const ctx = await context();
    await requireCloudWriteAccess(ctx);
    requireModule(ctx, "upkeep");
    const caller = callerOf(ctx);
    const input = requestSchema.parse(await body(request));
    const json = (value: unknown) => NextResponse.json(value);
    switch (input.action) {
      case "create_place": return json(await createPlace(caller, input.place));
      case "update_place": return json(await updatePlace(caller, input.id, input.version, input.place));
      case "delete_place": return json(await deletePlace(caller, input.id));
      case "create_part": return json(await createPart(caller, input.part));
      case "create_from_template": return json(await createPartFromTemplate(caller, input.template, input.part));
      case "update_part": {
        const saved = await updatePart(caller, input.id, input.version, input.part);
        // Drifttimmar or a pause changed: the part's plans fill again (a failure here never undoes the saved part).
        await partPlansChanged(caller.organizationId, input.id).catch(() => undefined);
        return json(saved);
      }
      case "delete_part": { const { removedFiles } = await deletePart(caller, input.id); for (const file of removedFiles) await remove(file); return json({ ok: true }); }
      case "main_image": return json(await setMainImage(caller, input.id));
      case "delete_image": { await remove(await removeImage(caller, input.id)); return json({ ok: true }); }
      case "link_spare": return json(await linkSparePart(caller, input.partId, { article: input.article, itemId: input.itemId, quantity: input.quantity }));
      case "unlink_spare": return json(await unlinkSparePart(caller, input.id));
      case "create_location": return json(await createLocation(caller, input.location));
      case "update_location": return json(await updateLocation(caller, input.id, input.location));
      case "delete_location": return json(await deleteLocation(caller, input.id));
      case "add_store_item": return json(await addStoreItem(caller, input.article));
      case "update_store_item": return json(await updateStoreItem(caller, input.id, { ...input.item, ...(input.minQuantity === undefined ? {} : { minQuantity: input.minQuantity }) }));
      case "assign_store_number": return json(await assignStoreNumber(caller, input.id, { storeId: input.storeId }));
      case "delete_store_item": return json(await deleteStoreItem(caller, input.id));
      case "receive": return json(await receive(caller, input.move));
      case "count": return json(await count(caller, input.move));
      case "withdraw": return json(await withdraw(caller, input.move));
      case "return": return json(await returnWithdrawal(caller, input.id));
      // The store orders through a purchase: the only part of Underhåll that needs Inköp och artiklar.
      case "order": requireModule(ctx, "purchasing"); return json(await orderItem(caller, input.id, { quantity: input.quantity }));
      case "create_item": return json(await createItem(caller, input.item));
      case "update_item": {
        const saved = await updateItem(caller, input.id, input.version, input.item);
        // A plan's occurrence in a round (2026-11-27): done or Utgår makes the next; a failure here never undoes the saved item.
        await planItemChanged(caller.organizationId, saved.planId).catch(() => undefined);
        return json(saved);
      }
      case "delete_item": return json(await deleteItem(caller, input.id));
      case "report_fault": return json(await reportFault(caller, input.report));
      case "create_plan": return json(await createPlan(caller, input.plan));
      case "update_plan": return json(await updatePlan(caller, input.id, input.version, input.plan));
      case "delete_plan": return json(await deletePlan(caller, input.id));
      case "activate_order": return json(await activateOrder(caller, input.id));
      case "postpone_order": return json(await postponeOrder(caller, input.id, input.day));
      case "save_image_map": { const { version, removedFiles } = await saveImageMap(caller, input.owner, input.version, input.map); for (const file of removedFiles) await remove(file); return json({ version }); }
      case "delete_image_map": { const { removedFiles } = await deleteImageMap(caller, input.owner, input.version); for (const file of removedFiles) await remove(file); return json({ ok: true }); }
      case "save_map_symbols": return json(await saveCompanySymbols(caller, input.version, input.symbols));
      // Förrådsartiklar (ärende #25): "Hur många användes?" answered on the work order – drawn once (lib/maintenance/plan-articles-server.ts).
      case "answer_articles": return json(await answerArticles(caller, input.workOrderId, input.answers));
    }
  } catch (error) {
    return failure(error);
  }
}
