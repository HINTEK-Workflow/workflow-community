import { LEGAL_INFO_PAGES, LEGAL_LINKS } from "@ee/present";
import { serverExtensions } from "@/lib/extensions/server";
import { prisma } from "@/lib/db";
import { INSTALLATION_DOCUMENTS, isInstallationDocument, readInstallationDocument } from "@/lib/legal/installation-documents";

export type ShownLegalDocument =
  | { kind: "text"; title: string; version: string | null; content: string }
  | { kind: "purpose"; title: string; purpose: readonly string[]; file: string };

/**
 * The legal documents (2026-09-30): Workflow's published texts come from ee/; any other installation shows its
 * own file from legal/<key>.md, or a short description of what the document is for until the operator has added it.
 * Shared by the page (app/(public)/legal/[document]) and the sitemap, which lists only documents with a text.
 */
export async function shownLegalDocument(key: string): Promise<ShownLegalDocument | null> {
  if (key === BETA_KEY) return betaDocument();
  // The information pages (sub-processors, support) come only from ee/: an installation without it has no such page.
  if (!LEGAL_LINKS.some((link) => link.key === key) && !LEGAL_INFO_PAGES.some((page) => page.key === key)) return null;
  const hintek = await serverExtensions.legalDocument(key);
  if (hintek) return { kind: "text", ...hintek };
  if (!isInstallationDocument(key)) return null;
  const entry = INSTALLATION_DOCUMENTS[key];
  const own = await readInstallationDocument(key);
  return own ? { kind: "text", title: entry.title, version: null, content: own }
    : { kind: "purpose", title: entry.title, purpose: entry.purpose, file: `legal/${key}.md` };
}

/** The keys of the legal documents that have a text (a page with only the purpose is not worth a search hit). */
export async function legalKeysWithText(): Promise<string[]> {
  const keys = [...LEGAL_LINKS, ...LEGAL_INFO_PAGES].map((link) => link.key);
  const shown = await Promise.all(keys.map(async (key): Promise<string | null> => ((await shownLegalDocument(key))?.kind === "text" ? key : null)));
  return shown.filter((key): key is string => key !== null);
}

export const BETA_KEY = "beta";
const BETA_TITLE = "Betavillkor";

/**
 * Betavillkor (2026-12-02): the beta terms have no file; the page shows the published version, the one a beta company
 * accepts, from the legal documents. Until one is published the page says so. Not in the row of legal links or the sitemap:
 * only the beta link's page and the beta company's own documents lead here.
 */
async function betaDocument(): Promise<ShownLegalDocument> {
  const now = new Date();
  const document = await prisma.legalDocument.findFirst({
    where: { type: "BETA", status: "PUBLISHED", publishedAt: { lte: now }, revokedAt: null, version: { not: { startsWith: "qa-only-" } },
      OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    select: { version: true, content: true },
  }).catch(() => null);
  return document ? { kind: "text", title: BETA_TITLE, version: document.version, content: document.content }
    : { kind: "text", title: BETA_TITLE, version: null, content: "Betavillkoren är inte publicerade ännu." };
}
