import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { serverExtensions } from "@/lib/extensions/server";
import { publicInstance } from "@/lib/instance";
import { indexablePublicSite } from "@/lib/seo/server";
import { featurePageMetadata } from "@/lib/site-metadata";

type SectionKey = Parameters<NonNullable<typeof serverExtensions.landingSection>>[0]["page"];

/**
 * The pages beside the public start page (2026-12-13: /kom-igang, /funktioner, /planer; /vanliga-fragor and /kontakt answer 301 since
 * 2026-12-17, lib/former-pages.ts). Without the landing page
 * (Community, or LANDING_EDITOR_ENABLED=false) or while a page has nothing to show, the address answers 404.
 */
async function decide(page: SectionKey) {
  if (!publicInstance().features.landingEditor || !serverExtensions.landingSection) return null;
  const user = await getCurrentUser().catch(() => null);
  const shown = await serverExtensions.landingSection({ page, superadmin: user?.role === "SUPERADMIN" });
  return shown.kind === "render" ? shown : null;
}

export async function sectionMetadata(page: SectionKey): Promise<Metadata> {
  const shown = await decide(page);
  if (!shown) return { title: "Sidan finns inte" };
  const open = shown.indexable ? await indexablePublicSite() : null;
  return featurePageMetadata(publicInstance().name, open?.site.siteOrigin ?? null, shown.seo);
}

export async function sectionPage(page: SectionKey) {
  const shown = await decide(page);
  if (!shown) notFound();
  return shown.node;
}
