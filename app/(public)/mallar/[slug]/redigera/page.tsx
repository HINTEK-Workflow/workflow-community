import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { serverExtensions } from "@/lib/extensions/server";
import { publicInstance } from "@/lib/instance";
import { featurePageMetadata } from "@/lib/site-metadata";

export const dynamic = "force-dynamic";

/**
 * Öppna och redigera mall utan konto (beslut 2026-12-12): /mallar/<namn>/redigera opens one template in the form builder's sheet
 * (ee/landing/ui/template-editor.tsx). The changes are only in the visitor's page: the server gives the page and gets nothing back.
 * The same templates, switches and 404 as the template's own page (../page.tsx); never indexed and not in the sitemap.
 */
const SLUG = /^[a-z0-9-]{1,60}$/;

async function decide(raw: string) {
  if (!publicInstance().features.landingEditor || !serverExtensions.landingTemplates) return null;
  const user = await getCurrentUser().catch(() => null);
  const shown = await serverExtensions.landingTemplates({ superadmin: user?.role === "SUPERADMIN", slug: SLUG.test(raw) ? raw : "-", edit: true });
  return shown.kind === "render" ? shown : null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const shown = await decide((await params).slug);
  return shown ? featurePageMetadata(publicInstance().name, null, shown.seo) : { title: "Sidan finns inte" };
}

export default async function EditTemplatePage({ params }: { params: Promise<{ slug: string }> }) {
  const shown = await decide((await params).slug);
  if (!shown) notFound();
  return shown.node;
}
