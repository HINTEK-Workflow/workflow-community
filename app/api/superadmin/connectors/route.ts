// Integrationsmotorn (#77, 2026-12-19): the superadmin's library of connections. Open core (lib/extensions/core-routes.ts).
import { coreRoute } from "@/lib/extensions/core-routes";

export const dynamic = "force-dynamic";
const route = coreRoute("superadmin/connectors");
export const GET = route.GET;
export const POST = route.POST;
