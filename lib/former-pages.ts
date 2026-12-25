import { publicInstance } from "@/lib/instance";
import { publicSite, startHref } from "@/lib/public-site";
import { isTemplateSlug, TEMPLATE_PAGES_PATH, templatePageHref } from "@/lib/workflow/template-bank-list";

/**
 * Kontakta oss and Vanliga frågor are parts of the start page (2026-12-17, ärende #75: "ALLT på startsidan – inga extra sidor"). Their
 * old pages answer 301 to the part, so old links, bookmarks and search engines land in the right place; the public site's start page when
 * there is one. Without the landing page (Community, LANDING_EDITOR_ENABLED=false) the addresses answer 404 as before. The anchors are the
 * landing page's (ee/landing/landing-public.ts: CONTACT_ANCHOR, FAQ_ANCHOR).
 */
export const FORMER_PAGE_PARTS = { "/kontakt": "kontakt", "/vanliga-fragor": "fragor" } as const;
export type FormerPage = keyof typeof FORMER_PAGE_PARTS;

type Source = Record<string, string | undefined>;

const moved = (path: string, source: Source): Response => publicInstance(source).features.landingEditor
  ? new Response(null, { status: 301, headers: { Location: `${startHref(publicSite(source))}${path}` } })
  : new Response("Sidan finns inte", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });

export const formerPageRedirect = (page: FormerPage, source: Source = process.env): Response => moved(`#${FORMER_PAGE_PARTS[page]}`, source);

/**
 * /mallar/<namn>/redigera (2026-12-12 to 2026-12-24) was an editor of its own on the public site. Templates are changed only in Workflow's
 * own editor now, so old links and search engines get the template's page, which has the button to it; an unknown name gets the list.
 */
export const formerTemplateEditorRedirect = (slug: string, source: Source = process.env): Response =>
  moved((isTemplateSlug(slug) ? templatePageHref(slug) : TEMPLATE_PAGES_PATH).slice(1), source);
