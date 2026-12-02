/**
 * Larm för Facebook och Instagram (2026-11-10): the nightly job (keys:alerts) asks Meta about every company's token and
 * mails the company's admins a week before something runs out, and when the connection has stopped working – once per state
 * and token, never every night. Pure rules here; lib/meta/alerts-server.ts does the work.
 *
 * Since 2026-12-02 the alarm follows the page's token, which is the one publishing uses: once a page is chosen the user token's
 * 60 days are not told (a page token read with a long-lived user token has no expiry of its own). Meta's data access (90 days)
 * does not cover the pages_* permissions but does cover Instagram's, so it is told only while an Instagram account is connected,
 * and then as Instagram's ("instagram" when it has run out: Facebook still works). Without a chosen page the user token's own
 * dates count as before.
 */
export type MetaAlertState = "expiring" | "invalid" | "instagram";
const DAY = 86_400_000;
export const META_ALERT_DAYS = 7;

type Row = { status: string; userTokenExpiresAt: Date | null; dataAccessExpiresAt: Date | null; pageChosen?: boolean; instagram?: boolean };

/** The dates that matter for this connection: the user token's only while no page is chosen, the data access only with Instagram then. */
function datesOf(row: Row): Date[] {
  const dates = row.pageChosen ? [row.instagram ? row.dataAccessExpiresAt : null] : [row.userTokenExpiresAt, row.dataAccessExpiresAt];
  return dates.filter((date): date is Date => Boolean(date));
}

/** What the admins should hear about now, or null. */
export function metaAlertState(row: Row, now = new Date()): MetaAlertState | null {
  if (row.status === "invalid") return "invalid";
  const dates = datesOf(row);
  if (dates.some((date) => date.getTime() <= now.getTime())) return row.pageChosen ? "instagram" : "invalid";
  if (dates.some((date) => date.getTime() - now.getTime() <= META_ALERT_DAYS * DAY)) return "expiring";
  return null;
}

/**
 * The mark that a mail was sent: per company, state and token (a new token is a new mark, so the same state on a later token is
 * told again; the same state on the same token never twice).
 */
export const metaAlertAction = (organizationId: string, state: MetaAlertState, tokenTag: string) => `meta_alert:${organizationId}:${state}:${tokenTag.slice(-16)}`;

/** The mail's subject and first line, short and plain. */
export function metaAlertText(state: MetaAlertState, row: Row & { pageName: string | null }) {
  const day = (date: Date | null) => (date ? date.toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" }) : null);
  const page = row.pageName ? ` (${row.pageName})` : "";
  if (state === "invalid") return { subject: "Facebook och Instagram fungerar inte", line: `Kopplingen till Facebook och Instagram${page} fungerar inte längre. Inget kan publiceras förrän en ny token är inlagd.` };
  if (state === "instagram") return { subject: "Instagram fungerar inte", line: `Metas dataåtkomst för Instagram${page} har gått ut. Facebook fungerar, men inget kan publiceras på Instagram förrän en ny token är inlagd.` };
  const soonest = datesOf(row).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
  if (row.pageChosen) return { subject: "Instagram: dataåtkomsten går ut snart", line: `Metas dataåtkomst för Instagram${page} går ut ${day(soonest) ?? "snart"}. Facebook påverkas inte.` };
  return { subject: "Facebook och Instagram: token går ut snart", line: `Token för Facebook och Instagram${page} går ut ${day(soonest) ?? "snart"}.` };
}
