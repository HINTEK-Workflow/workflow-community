import { SIGN_IN_METHOD_LABELS } from "@/lib/auth/session-rules";
import { SECURITY_EVENT_TYPES, type SecurityEventType } from "@/lib/security/security-log-core";
import { hasWord } from "./model";
import { CENTRAL_FIELDS, isCentralField } from "@/lib/secrets/central-fields";

/**
 * The security log's `detail` in plain Swedish (2026-12-14). The log keeps fixed words from the code – a sign-in method,
 * a central key's field name, the counts of Kontrollera och synka – and never a value. What is stored is not changed (the log is
 * chained); only what is shown is.
 */
/** The store's own access token, saved beside the central fields (ee/secrets/vault-connection-rules.ts). */
const OTHER_PARTS: Record<string, string> = { "vault.accessToken": "Nyckelvalvet – åtkomsttoken" };
export const settingLabel = (name: string): string | null => (isCentralField(name) ? CENTRAL_FIELDS[name].label : OTHER_PARTS[name] ?? null);

/** The log keeps this many characters: a longer list of names was cut, so its last name may be half a word. */
const STORED_LENGTH = 120;
const OUTCOME: Record<string, string> = { klar: "Allt synkroniserat", stoppad: "Stoppad", "ej-klar": "Inte klart" };

/** "ej-klar ok=4 fel=0 ejprovad=5 saknas=7 kopior=0 stripe.secretKey,…" (ee/secrets/central-sync.ts syncSecurityDetail) in words. */
export function syncDetailText(detail: string): string {
  const match = /^(klar|stoppad|ej-klar)((?: [a-z]+=\d+)+)(?: (.+))?$/.exec(detail);
  if (!match) return detail;
  const counts = Object.fromEntries([...match[2].matchAll(/([a-z]+)=(\d+)/g)].map(([, key, value]) => [key, Number(value)]));
  const parts = [
    counts.ok ? `${counts.ok} fungerar` : "", counts.fel ? `${counts.fel} fungerar inte` : "", counts.ejprovad ? `${counts.ejprovad} inte provade` : "",
    counts.saknas ? `${counts.saknas} saknas` : "", counts.kopior ? `${counts.kopior} ${counts.kopior === 1 ? "kopia skriven" : "kopior skrivna"}` : "",
  ].filter(Boolean);
  const names = (match[3] ?? "").split(",").map((name) => name.trim()).filter(Boolean);
  const known = names.map(settingLabel).filter((label): label is string => Boolean(label));
  const cut = detail.length >= STORED_LENGTH || known.length < names.length;
  return `${OUTCOME[match[1]]}${parts.length ? `: ${parts.join(", ")}` : ""}${known.length ? `. Behöver åtgärd: ${known.join(", ")}${cut ? " med flera" : ""}` : ""}`;
}

export function securityDetailText(type: string, detail: string): string {
  if (type === "login_ok") return SIGN_IN_METHOD_LABELS[detail] ?? detail;
  if (type === "central_sync_run") return syncDetailText(detail);
  return settingLabel(detail) ?? detail;
}

export const securityTypeLabel = (type: string): string => SECURITY_EVENT_TYPES[type as SecurityEventType] ?? type;

/** The stored types and details whose shown text holds the word: a whole type when its name does, otherwise its details. */
export function securityMatches(kinds: readonly { type: string; detail: string }[], word: string): ({ type: { in: string[] } } | { type: string; detail: { in: string[] } })[] {
  const whole = [...new Set(kinds.filter((kind) => hasWord(securityTypeLabel(kind.type), word)).map((kind) => kind.type))];
  const details = new Map<string, string[]>();
  for (const kind of kinds) if (!whole.includes(kind.type) && hasWord(securityDetailText(kind.type, kind.detail), word)) details.set(kind.type, [...(details.get(kind.type) ?? []), kind.detail]);
  return [...(whole.length ? [{ type: { in: whole } }] : []), ...[...details].map(([type, values]) => ({ type, detail: { in: values } }))];
}
