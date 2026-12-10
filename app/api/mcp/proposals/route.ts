// Part of the open core (lib/extensions/core-routes.ts): the person's own proposals from their AI app over MCP (#62 etapp 6).
import { coreRoute } from "@/lib/extensions/core-routes";

export const dynamic = "force-dynamic";
const route = coreRoute("mcp/proposals");
export const GET = route.GET;
