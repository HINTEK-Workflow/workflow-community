/** The addresses of Hjälp: every chapter is `&step=<key>`, on a phone a screen and elsewhere a part of the page it rolls to. */
export const HELP_HREF = "/?view=help";
/** Tidigare versioner (2026-12-14): the older release notes on a page of their own, at every width. */
export const HELP_ARCHIVE_KEY = "versioner";
export const helpHref = (key: string) => `${HELP_HREF}&step=${key}`;
/** The chapter's anchor; the running version's news keep the address they always had (#nytt). */
export const helpAnchor = (key: string) => (key === "nytt" ? "nytt" : `hjalp-${key}`);
