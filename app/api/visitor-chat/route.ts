// Questions from visitors who are not signed in: the demo, Kontakt and Vanliga frågor (2026-12-13, lib/api-handlers/visitor-chat.ts).
import { coreRoute } from "@/lib/extensions/core-routes";

export const dynamic = "force-dynamic";
const route = coreRoute("visitor-chat");
export const GET = route.GET;
export const POST = route.POST;
