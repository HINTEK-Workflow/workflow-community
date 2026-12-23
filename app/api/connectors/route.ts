// Integrationsmotorn (#77, 2026-12-19): the company admin's connections from the library. Open core (lib/extensions/core-routes.ts).
import { coreRoute } from "@/lib/extensions/core-routes";

export const dynamic = "force-dynamic";
const route = coreRoute("connectors");
export const GET = route.GET;
export const POST = route.POST;
