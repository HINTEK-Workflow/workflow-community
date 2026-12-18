import { z } from "zod";
import { NOTICE_KINDS, type NoticeChannel, type NoticeKind } from "@/lib/workflow/notice-channels";
import { normalizeE164 } from "@/lib/sms/phone";

/**
 * Notiser och larm – företagets regler (2026-12-01). Pure, so the settings page, the server and the tests use the same.
 *
 * - SMS ingår inte med serverlagring: varje företag (Cloud och Community) använder sin EGEN leverantörsnyckel; inget faktureras via Workflow.
 *   A later Workflow service would be one more provider (with its own billing in ee/), not a change here.
 * - The key is an IntegrationKey EXTERNAL with provider `sms:<leverantör>`, sealed with the company's data key.
 * - Vilka händelser: what the company allows per kind and channel. E-mail and push allow every kind from the start (as before);
 *   SMS only Maskinlarm (with the on-call) and Akuta arbetsordrar, the rest can be chosen by the company.
 * - Månadstak: SMS parts per calendar month (Swedish time); a warning at 80 % and 100 %, and nothing more goes out at the cap.
 * - SMS only to the company's staff (never to customers), and never in the Local (file) storage mode.
 */
export const SMS_PROVIDERS = ["46elks", "generic", "gatewayapi", "prosms"] as const;
export type SmsProviderId = (typeof SMS_PROVIDERS)[number];
export const SMS_PROVIDER_LABEL: Record<SmsProviderId, string> = { "46elks": "46elks", generic: "Generic Mobile", gatewayapi: "GatewayAPI", prosms: "proSMS" };
/** The account name field per provider, or null where the key alone is enough. */
export const SMS_USERNAME_LABEL: Record<SmsProviderId, string | null> = { "46elks": "API-användare", generic: null, gatewayapi: null, prosms: "Användarnamn" };
export const SMS_SECRET_LABEL: Record<SmsProviderId, string> = { "46elks": "API-lösenord", generic: "API-nyckel", gatewayapi: "API-token", prosms: "API-nyckel" };
/** Only 46elks has a dry run of its own; with the others test mode keeps everything inside Workflow. */
export const SMS_DRY_RUN: Record<SmsProviderId, boolean> = { "46elks": true, generic: false, gatewayapi: false, prosms: false };
/** Whether the provider takes a receipt address per message (GatewayAPI's webhook is set in its own control panel). */
export const SMS_RECEIPT_PER_MESSAGE: Record<SmsProviderId, boolean> = { "46elks": true, generic: true, gatewayapi: false, prosms: true };
export const smsKeyProvider = (provider: SmsProviderId) => `sms:${provider}`;
export const SMS_KEY_NAME = "Företagets SMS-nyckel";

export const SMS_CHANNEL: NoticeChannel = "SMS";
export const DEFAULT_SMS_KINDS: readonly NoticeKind[] = ["MACHINE_ALARM", "URGENT"];
/** The kinds a company can set rules for: the product kinds are the installation's superadmin's, not a company's. */
const PRODUCT_KINDS = new Set<string>(["NEWSLETTER_DRAFT", "SERVER_UPDATES", "ISSUE_REPORTS"]);
export const COMPANY_NOTICE_KINDS = NOTICE_KINDS.filter((kind) => !PRODUCT_KINDS.has(kind.key));
export const COMPANY_KIND_KEYS = COMPANY_NOTICE_KINDS.map((kind) => kind.key) as NoticeKind[];
export const RULE_CHANNELS = ["EMAIL", "PUSH", "SMS"] as const satisfies readonly NoticeChannel[];
export const RULE_CHANNEL_LABEL: Record<(typeof RULE_CHANNELS)[number], string> = { EMAIL: "E-post", PUSH: "Push", SMS: "SMS" };

export type AllowedMap = Record<string, NoticeChannel[]>;

/** What the company allows for a kind: the stored choice, or the defaults (e-mail and push yes, SMS only for the default kinds). */
export function allowedChannels(stored: unknown, kind: string): NoticeChannel[] {
  const map = stored && typeof stored === "object" && !Array.isArray(stored) ? stored as Record<string, unknown> : {};
  const saved = map[kind];
  if (Array.isArray(saved)) return RULE_CHANNELS.filter((channel) => saved.includes(channel));
  // A product kind is not the company's: e-mail and push as before, never SMS.
  if (!COMPANY_KIND_KEYS.includes(kind as NoticeKind)) return ["EMAIL", "PUSH"];
  return DEFAULT_SMS_KINDS.includes(kind as NoticeKind) ? ["EMAIL", "PUSH", "SMS"] : ["EMAIL", "PUSH"];
}
export const channelAllowed = (stored: unknown, kind: string, channel: NoticeChannel) => allowedChannels(stored, kind).includes(channel);
/** The full table for the page and the save: every company kind with its channels. */
export const allowedTable = (stored: unknown): AllowedMap => Object.fromEntries(COMPANY_KIND_KEYS.map((kind) => [kind, allowedChannels(stored, kind)]));
/** The kinds the company allows by SMS. */
export const smsKinds = (stored: unknown): NoticeKind[] => COMPANY_KIND_KEYS.filter((kind) => channelAllowed(stored, kind, "SMS"));

/**
 * Whether a notice of these kinds may go to a person by SMS: the company allows SMS for one of the kinds AND the person chose
 * that kind. "Kräver åtgärd" from the start never goes by SMS – SMS is always the person's own yes.
 */
export function smsWanted(input: { itemKinds: readonly NoticeKind[]; personKinds: readonly NoticeKind[]; companyAllowed: unknown }) {
  return input.itemKinds.some((kind) => input.personKinds.includes(kind) && channelAllowed(input.companyAllowed, kind, "SMS"));
}

/** Alphanumeric sender: 2–11 letters A–Z/a–z and digits with at least one letter; or a number in E.164 (needed for replies). */
export function validSender(value: string): boolean {
  const trimmed = value.trim();
  if (/^[A-Za-z0-9]{2,11}$/.test(trimmed) && /[A-Za-z]/.test(trimmed)) return true;
  return trimmed.startsWith("+") && normalizeE164(trimmed) === trimmed;
}
export const SENDER_HINT = "Högst 11 tecken, bara A–Z och siffror (inga å, ä, ö eller mellanslag), eller ett nummer med +46.";

export const CAP_MAX = 100_000;
export type CapState = { used: number; cap: number; level: 0 | 80 | 100; blocked: boolean };
/** The month's use against the cap: level 80 from 80 %, 100 and blocked at the cap. A cap of 0 blocks every SMS. */
export function capState(used: number, cap: number): CapState {
  if (cap <= 0) return { used, cap, level: 100, blocked: true };
  const level = used >= cap ? 100 : used >= cap * 0.8 ? 80 : 0;
  return { used, cap, level, blocked: used >= cap };
}
/** Whether `parts` more parts fit under the cap this month. */
export const capAllows = (used: number, parts: number, cap: number) => cap > 0 && used + parts <= cap;
/** A warning to record once per month and level, or null. */
export function capWarning(state: CapState, warned: { month: string | null; level: number }, month: string): 80 | 100 | null {
  if (!state.level) return null;
  if (warned.month === month && warned.level >= state.level) return null;
  return state.level;
}

/** What the admin saves from the key card. */
export const smsSettingsInput = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save"),
    on: z.boolean(),
    provider: z.enum(SMS_PROVIDERS),
    username: z.string().trim().max(120).default(""),
    sender: z.string().trim().max(16).default(""),
    testMode: z.boolean(),
    /** A new secret; empty keeps the saved one. */
    secret: z.string().trim().max(400).optional(),
    removeKey: z.boolean().optional(),
  }).strict(),
  z.object({ action: z.literal("check") }).strict(),
  z.object({ action: z.literal("test") }).strict(),
  z.object({ action: z.literal("cap"), cap: z.number().int().min(0).max(CAP_MAX) }).strict(),
  z.object({ action: z.literal("allowed"), allowed: z.record(z.string(), z.array(z.enum(RULE_CHANNELS)).max(3)) }).strict(),
]);
export type SmsSettingsInput = z.infer<typeof smsSettingsInput>;

/** Why SMS cannot be sent for the company right now, or null. */
export function smsProblem(input: { on: boolean; keyStored: boolean; sender: string; username: string; provider: SmsProviderId }): string | null {
  if (!input.on) return "SMS är avstängt för företaget.";
  if (!input.keyStored) return `Nyckeln till ${SMS_PROVIDER_LABEL[input.provider]} saknas.`;
  if (SMS_USERNAME_LABEL[input.provider] && !input.username.trim()) return `${SMS_USERNAME_LABEL[input.provider]} saknas.`;
  if (!validSender(input.sender)) return `Avsändaren saknas eller ser fel ut. ${SENDER_HINT}`;
  return null;
}

/** The test SMS's text: no company data, just that it works. */
export const testSmsText = (instance: string) => `${instance}: Det här är ett test-SMS. SMS-notiserna fungerar.`;
/** The one-time code's text. */
export const codeSmsText = (instance: string, code: string) => `${code} är din kod för att verifiera mobilnumret i ${instance}. Koden gäller i 10 minuter.`;
