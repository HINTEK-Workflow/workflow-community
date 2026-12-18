import { INSTAGRAM_SCOPES, missingScopes, type TokenInfo } from "./graph";

/**
 * The Meta connection's status from Meta's answer about a token (2026-12-02, sociala medier-utredningen). Pure, so the rules are
 * tested without a database.
 *
 * Publishing uses only the page's own token (lib/meta/server.ts preparePublish). A page token read with a long-lived user token
 * has no expiry date of its own, so once a page is chosen the user token's 60 days do not matter for publishing and are not
 * warned about. Meta's data access (90 days after the person's last activity) does not cover the pages_* permissions, but it
 * does cover instagram_basic and instagram_content_publish, so it counts only while an Instagram account is connected – and
 * then only Instagram stops, Facebook goes on.
 *
 * `page` absent: no page chosen yet, so the user token is what Workflow needs (to read the pages) and its own dates count.
 */
export type MetaTokenStatus = "ok" | "action" | "invalid";
const SOON_MS = 7 * 24 * 60 * 60_000;
const NEW_TOKEN = "Hämta en ny token i Graph API Explorer och klistra in den här.";

export function statusFromToken(info: TokenInfo, now = Date.now(), page?: { instagram: boolean }): { status: MetaTokenStatus; message: string | null } {
  if (!info.valid) return { status: "invalid", message: `Token gäller inte längre. ${NEW_TOKEN}` };
  const missing = missingScopes(info.scopes);
  if (missing.length) {
    const onlyInstagram = missing.every((scope) => (INSTAGRAM_SCOPES as readonly string[]).includes(scope));
    return { status: "action", message: `Token saknar behörighet: ${missing.join(", ")}.${onlyInstagram ? " Facebook fungerar, men inte Instagram." : ""} Hämta en ny token med alla sex.` };
  }
  if (info.expiresAt && info.expiresAt.getTime() <= now) return { status: "invalid", message: `Token har gått ut. ${NEW_TOKEN}` };
  const dataAccessLeft = info.dataAccessExpiresAt ? info.dataAccessExpiresAt.getTime() - now : null;
  if (page) {
    if (page.instagram && dataAccessLeft !== null && dataAccessLeft <= 0) return { status: "action", message: `Metas dataåtkomst för Instagram har gått ut. Facebook fungerar, men inte Instagram. ${NEW_TOKEN}` };
    if (page.instagram && dataAccessLeft !== null && dataAccessLeft < SOON_MS) return { status: "action", message: `Metas dataåtkomst för Instagram går ut inom en vecka. Facebook påverkas inte. ${NEW_TOKEN}` };
    if (info.expiresAt && info.expiresAt.getTime() - now < SOON_MS) return { status: "action", message: `Sidans token går ut inom en vecka. ${NEW_TOKEN}` };
    return { status: "ok", message: null };
  }
  if (dataAccessLeft !== null && dataAccessLeft < SOON_MS) return { status: "action", message: `Metas dataåtkomst går ut inom en vecka. ${NEW_TOKEN}` };
  if (info.expiresAt && info.expiresAt.getTime() - now < SOON_MS) return { status: "action", message: `Token går ut inom en vecka. ${NEW_TOKEN}` };
  return { status: "ok", message: null };
}
