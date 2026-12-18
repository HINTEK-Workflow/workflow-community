import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { serverExtensions } from "@/lib/extensions/server";
import { publicInstance } from "@/lib/instance";
import { indexablePublicSite } from "@/lib/seo/server";
import { featurePageMetadata } from "@/lib/site-metadata";

export const dynamic = "force-dynamic";

/**
 * A template's own page (beslut 2026-12-11, ärende #68): /mallar/<namn> shows one template as plain text – its sections, its points and
 * what is filled in – with the empty template to download (ee/landing/ui/landing-templates.tsx). Only the templates on the list in the
 * code have an address (lib/workflow/template-bank-list.ts); any other name shows the list with a short line, never an error and never
 * another form. Without the landing page (Community, or LANDING_EDITOR_ENABLED=false) and while the page is switched off: 404.
 */
// Only small letters, digits and dashes reach the extension; anything else is the same as an unknown template.
const SLUG = /^[a-z0-9-]{1,60}$/;

async function decide(raw: string) {
  if (!publicInstance().features.landingEditor || !serverExtensions.landingTemplates) return null;
  const slug = SLUG.test(raw) ? raw : "-";
  const user = await getCurrentUser().catch(() => null);
  const shown = await serverExtensions.landingTemplates({ superadmin: user?.role === "SUPERADMIN", slug });
  return shown.kind === "render" ? shown : null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const shown = await decide(slug);
  if (!shown) return { title: "Sidan finns inte" };
  const open = shown.indexable ? await indexablePublicSite() : null;
  return featurePageMetadata(publicInstance().name, open?.site.siteOrigin ?? null, shown.seo);
}

export default async function TemplatePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const shown = await decide(slug);
  if (!shown) notFound();
  return shown.node;
}
