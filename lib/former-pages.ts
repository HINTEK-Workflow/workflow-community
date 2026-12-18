import { publicInstance } from "@/lib/instance";
import { publicSite, startHref } from "@/lib/public-site";

/**
 * Kontakta oss and Vanliga frågor are parts of the start page (2026-12-17, ärende #75: "ALLT på startsidan – inga extra sidor"). Their
 * old pages answer 301 to the part, so old links, bookmarks and search engines land in the right place; the public site's start page when
 * there is one. Without the landing page (Community, LANDING_EDITOR_ENABLED=false) the addresses answer 404 as before. The anchors are the
 * landing page's (ee/landing/landing-public.ts: CONTACT_ANCHOR, FAQ_ANCHOR).
 */
export const FORMER_PAGE_PARTS = { "/kontakt": "kontakt", "/vanliga-fragor": "fragor" } as const;
export type FormerPage = keyof typeof FORMER_PAGE_PARTS;

type Source = Record<string, string | undefined>;

export function formerPageRedirect(page: FormerPage, source: Source = process.env): Response {
  if (!publicInstance(source).features.landingEditor) return new Response("Sidan finns inte", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(null, { status: 301, headers: { Location: `${startHref(publicSite(source))}#${FORMER_PAGE_PARTS[page]}` } });
}
