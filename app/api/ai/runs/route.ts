// The person's own runs in the chat (HINTEGO ai som agent, 2026-12-13): the handler is lib/api-handlers/ai-runs.ts.
import { coreRoute } from "@/lib/extensions/core-routes";

export const dynamic = "force-dynamic";
const route = coreRoute("ai/runs");
export const GET = route.GET;
export const POST = route.POST;
