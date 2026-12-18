// The person's own Tillåt alltid, Fråga, Blockera (HINTEGO ai som agent, steg 3, 2026-12-13): the handler is lib/api-handlers/ai-run-permissions.ts.
import { coreRoute } from "@/lib/extensions/core-routes";

export const dynamic = "force-dynamic";
const route = coreRoute("ai/run-permissions");
export const GET = route.GET;
export const POST = route.POST;
