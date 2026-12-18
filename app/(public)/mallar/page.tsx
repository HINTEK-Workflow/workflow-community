import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { serverExtensions } from "@/lib/extensions/server";
import { publicInstance } from "@/lib/instance";
import { indexablePublicSite } from "@/lib/seo/server";
import { featurePageMetadata } from "@/lib/site-metadata";

export const dynamic = "force-dynamic";

/**
 * Mallar (beslut 2026-12-11, ärende #68): the templates for rounds, supervision and risk assessment that come with Workflow, listed on
 * one page with the landing page's top and footer and the texts from the landing editor (ee/landing/ui/landing-templates.tsx). Without
 * the landing page (Community, or LANDING_EDITOR_ENABLED=false) or while the page is switched off, the address answers 404.
 */
async function decide() {
  if (!publicInstance().features.landingEditor || !serverExtensions.landingTemplates) return null;
  const user = await getCurrentUser().catch(() => null);
  const shown = await serverExtensions.landingTemplates({ superadmin: user?.role === "SUPERADMIN" });
  return shown.kind === "render" ? shown : null;
}

export async function generateMetadata(): Promise<Metadata> {
  const shown = await decide();
  if (!shown) return { title: "Sidan finns inte" };
  const open = shown.indexable ? await indexablePublicSite() : null;
  return featurePageMetadata(publicInstance().name, open?.site.siteOrigin ?? null, shown.seo);
}

export default async function TemplatesPage() {
  const shown = await decide();
  if (!shown) notFound();
  return shown.node;
}
