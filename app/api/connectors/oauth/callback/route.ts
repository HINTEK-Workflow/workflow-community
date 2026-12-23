// The other system's answer to Anslut under Fler kopplingar (Integrationsmotorn Del 2, 2026-12-20), part of the open core.
import { coreRoute } from "@/lib/extensions/core-routes";

export const dynamic = "force-dynamic";
const route = coreRoute("connectors/oauth/callback");
export const GET = route.GET;
