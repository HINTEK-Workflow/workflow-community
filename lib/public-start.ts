import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { serverExtensions } from "@/lib/extensions/server";
import { publicInstance } from "@/lib/instance";
import { publicStartTarget, type PublicSite } from "@/lib/public-site";
import { indexablePublicSite } from "@/lib/seo/server";
import { publicStartMetadata } from "@/lib/site-metadata";

/**
 * The public site's start page: the landing page when it is published; while it is hidden the visitor goes to the app's login,
 * since sign-in, its cookies, passkeys and Google only work on the app's own address (lib/public-site.ts, publicStartTarget).
 */
export async function publicStart(site: PublicSite): Promise<ReactNode> {
  const shown = publicInstance().features.landingEditor
    ? await serverExtensions.landing({ superadmin: false, preview: false })
    : { kind: "hidden" as const };
  const start = publicStartTarget(shown.kind, site);
  if (start.kind === "redirect") redirect(start.location);
  return shown.kind === "render" ? shown.node : null;
}

/**
 * The link preview points at the public site itself (og:url, and the picture from there: PUBLIC_FILES in lib/public-site.ts);
 * title, description, picture and the Search Console code are the landing editor's (Sökmotorer, 2026-11-10).
 */
export async function publicStartPageMetadata(): Promise<Metadata> {
  const open = await indexablePublicSite();
  return open ? publicStartMetadata(publicInstance().name, open.site.siteOrigin, open.seo) : {};
}
