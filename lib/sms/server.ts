import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { absoluteUrl } from "@/lib/env";
import { publicInstance } from "@/lib/instance";
import { externalHint } from "@/lib/integrations/keys";
import { openCompanyKey, sealCompanyKey } from "@/lib/integrations/company-keys";
import { mailConfig } from "@/lib/mail/settings-server";
import { swedishParts } from "@/lib/swedish-time";
import { smsProvider } from "@/lib/sms/providers";
import { SmsProviderError, type FetchLike } from "@/lib/sms/providers/types";
import { countSms } from "@/lib/sms/segments";
import { smsLogKind } from "@/lib/sms/log";
import {
  allowedTable, capAllows, capState, capWarning, COMPANY_KIND_KEYS, RULE_CHANNELS, SENDER_HINT, SMS_CHANNEL, SMS_DRY_RUN, SMS_KEY_NAME, SMS_PROVIDER_LABEL,
  SMS_PROVIDERS, SMS_RECEIPT_PER_MESSAGE, SMS_USERNAME_LABEL, smsKeyProvider, smsProblem, testSmsText, validSender,
  type AllowedMap, type CapState, type SmsProviderId, type SmsSettingsInput,
} from "@/lib/sms/settings";

/**
 * SMS på servern (2026-12-01; reglerna i lib/sms/settings.ts). The company's own key is opened only here, in the company's
 * own run, with the company's own data key. Every SMS goes through `sendCompanySms`: the storage mode, a loopback QA instance,
 * the company's switch and key, the monthly cap and test mode are checked there, so no path can go around them. Nothing here
 * writes a phone number, a key or a message text to a log or to the company's history.
 */

export type NoticeSettings = {
  organizationId: string; smsOn: boolean; smsProvider: SmsProviderId; smsUsername: string; smsSender: string; smsTestMode: boolean;
  smsMonthlyCap: number; capWarnedMonth: string | null; capWarnedLevel: number; receiptToken: string; allowed: unknown;
  checkStatus: string | null; checkMessage: string | null; checkedAt: Date | null; updatedAt: Date | null; updatedBy: string | null;
};
const DEFAULTS = { smsOn: false, smsProvider: "46elks" as SmsProviderId, smsUsername: "", smsSender: "", smsTestMode: true, smsMonthlyCap: 200, capWarnedMonth: null, capWarnedLevel: 0, receiptToken: "", allowed: {}, checkStatus: null, checkMessage: null, checkedAt: null, updatedAt: null, updatedBy: null };

const providerOf = (value: string): SmsProviderId => ((SMS_PROVIDERS as readonly string[]).includes(value) ? value as SmsProviderId : "46elks");

export async function noticeSettings(organizationId: string): Promise<NoticeSettings> {
  const row = await prisma.organizationNoticeSettings.findUnique({ where: { organizationId } });
  return row ? { ...row, smsProvider: providerOf(row.smsProvider) } : { organizationId, ...DEFAULTS };
}

async function writeSettings(organizationId: string, data: Partial<Omit<NoticeSettings, "organizationId" | "updatedAt" | "allowed">> & { allowed?: AllowedMap }) {
  const token = (await prisma.organizationNoticeSettings.findUnique({ where: { organizationId }, select: { receiptToken: true } }))?.receiptToken;
  const receiptToken = token || randomBytes(24).toString("base64url");
  await prisma.organizationNoticeSettings.upsert({ where: { organizationId }, create: { organizationId, ...data, receiptToken }, update: { ...data, receiptToken } });
}

/** The company's newest active SMS key for the provider (sealed; opened only when an SMS is sent). */
export async function smsKeyRow(organizationId: string, provider: SmsProviderId) {
  return prisma.integrationKey.findFirst({
    where: { organizationId, kind: "EXTERNAL", provider: smsKeyProvider(provider), revokedAt: null, encryptedValue: { not: null } },
    orderBy: { createdAt: "desc" }, select: { id: true, encryptedValue: true, displayHint: true, updatedAt: true },
  });
}

/** Why no SMS may leave this installation or company at all, whatever the settings: Local storage, or a loopback QA instance. */
export async function smsBlockedReason(organizationId: string): Promise<string | null> {
  const organization = await prisma.organization.findUnique({ where: { id: organizationId }, select: { storageMode: true, isActive: true } });
  if (!organization || organization.storageMode !== "HINTEK_CLOUD") return "SMS finns bara när företagets data ligger på servern.";
  if (!organization.isActive) return "Företaget är pausat.";
  const mail = await mailConfig();
  // A loopback QA instance never sends (Workflow's rule), the same switch as e-mail and push.
  if (mail.blockedReason) return "SMS skickas aldrig från en lokal testinstans.";
  return null;
}

/** The first moment of the Swedish calendar month `now` is in. */
export function swedishMonthStart(now: Date): Date {
  const { year, month } = swedishParts(now);
  let start = new Date(Date.UTC(year, month - 1, 1) - 3 * 3_600_000);
  while (swedishParts(start).month !== month) start = new Date(start.getTime() + 3_600_000);
  return start;
}
export const monthKey = (now: Date) => { const { year, month } = swedishParts(now); return `${year}-${String(month).padStart(2, "0")}`; };

/** SMS parts sent this month (test mode and failures are not counted; a failure has 0 parts). */
export async function monthUsage(organizationId: string, now = new Date()): Promise<number> {
  const sum = await prisma.noticeDelivery.aggregate({ where: { organizationId, channel: SMS_CHANNEL, test: false, createdAt: { gte: swedishMonthStart(now) } }, _sum: { parts: true } });
  return sum._sum.parts ?? 0;
}

const receiptUrl = (settings: NoticeSettings) => {
  if (!SMS_RECEIPT_PER_MESSAGE[settings.smsProvider] || !settings.receiptToken) return null;
  const url = absoluteUrl(`/api/sms/receipt?org=${encodeURIComponent(settings.organizationId)}&t=${encodeURIComponent(settings.receiptToken)}`);
  // A provider can only call a public https address; on a computer the receipts are simply not asked for.
  return url.startsWith("https://") ? url : null;
};

async function credentials(settings: NoticeSettings) {
  const row = await smsKeyRow(settings.organizationId, settings.smsProvider);
  if (!row?.encryptedValue) return null;
  return { username: settings.smsUsername.trim(), secret: await openCompanyKey(settings.organizationId, row.id, row.encryptedValue) };
}

/** A warning in the company's history at 80 % and at 100 % of the cap, once a month each. */
async function recordCapWarning(settings: NoticeSettings, state: CapState, now: Date) {
  const month = monthKey(now);
  const level = capWarning(state, { month: settings.capWarnedMonth, level: settings.capWarnedLevel }, month);
  if (!level) return;
  await prisma.organizationNoticeSettings.updateMany({ where: { organizationId: settings.organizationId }, data: { capWarnedMonth: month, capWarnedLevel: level } });
  await prisma.administrationEvent.create({ data: { actorId: "system:sms", organizationId: settings.organizationId, action: "sms_cap_warning",
    detail: level === 100 ? `SMS: månadens tak (${state.cap} SMS-delar) är nått. Inga fler SMS går ut den här månaden.` : `SMS: 80 % av månadens tak är använt (${state.used} av ${state.cap} SMS-delar).` } }).catch(() => undefined);
}

export type SmsPurpose = "notice" | "test" | "code";
export type SmsOutcome =
  | { ok: true; id: string; parts: number; status: "queued" | "sent" | "failed"; test: boolean }
  | { ok: false; reason: "blocked" | "off" | "cap" | "error"; message: string; retryable?: boolean };

/**
 * One SMS from the company to one of its own people, through the company's own provider. Test mode holds back automatic notices
 * (46elks: its dry run; the others: nothing leaves Workflow); a test SMS and a verification code are always real, since a person
 * asked for them to their own number. The monthly cap counts every real SMS part.
 */
export async function sendCompanySms(input: { organizationId: string; to: string; message: string; purpose: SmsPurpose; now?: Date; fetchImpl?: FetchLike }): Promise<SmsOutcome> {
  const now = input.now ?? new Date();
  const blocked = await smsBlockedReason(input.organizationId);
  if (blocked) return { ok: false, reason: "blocked", message: blocked };
  const settings = await noticeSettings(input.organizationId);
  const row = await smsKeyRow(input.organizationId, settings.smsProvider);
  const problem = smsProblem({ on: settings.smsOn, keyStored: Boolean(row), sender: settings.smsSender, username: settings.smsUsername, provider: settings.smsProvider });
  if (problem) return { ok: false, reason: "off", message: problem };
  const parts = countSms(input.message).parts;
  const test = settings.smsTestMode && input.purpose === "notice";
  const used = test ? 0 : await monthUsage(input.organizationId, now);
  if (!test && !capAllows(used, parts, settings.smsMonthlyCap)) {
    await recordCapWarning(settings, capState(used, settings.smsMonthlyCap), now);
    return { ok: false, reason: "cap", message: settings.smsMonthlyCap > 0 ? "Månadens SMS-tak är nått." : "Företaget har satt månadens SMS-tak till 0." };
  }
  if (test && !SMS_DRY_RUN[settings.smsProvider]) return { ok: true, id: `test-${randomBytes(6).toString("hex")}`, parts, status: "queued", test: true };
  try {
    const keys = await credentials(settings);
    if (!keys) return { ok: false, reason: "off", message: `Nyckeln till ${SMS_PROVIDER_LABEL[settings.smsProvider]} saknas.` };
    const result = await smsProvider(settings.smsProvider, keys, input.fetchImpl).send({ to: input.to, from: settings.smsSender.trim(), message: input.message, receiptUrl: receiptUrl(settings), dryRun: test });
    if (!test) await recordCapWarning(settings, capState(used + result.parts, settings.smsMonthlyCap), now);
    return { ok: true, ...result, test };
  } catch (error) {
    if (error instanceof SmsProviderError) return { ok: false, reason: "error", message: error.message, retryable: error.retryable };
    // Only the name of an unexpected error is kept: never a key, a number or the text.
    console.error(`sms – oväntat fel: ${error instanceof Error ? error.name : "okänt fel"}`);
    return { ok: false, reason: "error", message: "SMS kunde inte skickas. Försök igen.", retryable: true };
  }
}

/** One line in NoticeDelivery for an SMS that is not a notice (test SMS, verification code), so the log and the cap see it. */
export async function recordSms(input: { organizationId: string; userId: string; key: string; outcome: SmsOutcome }) {
  const { outcome } = input;
  await prisma.noticeDelivery.create({ data: {
    organizationId: input.organizationId, userId: input.userId, key: input.key.slice(0, 190), channel: SMS_CHANNEL,
    status: outcome.ok ? outcome.status : "failed", parts: outcome.ok ? outcome.parts : 0, providerRef: outcome.ok ? outcome.id : null, test: outcome.ok ? outcome.test : false,
  } });
}

/** The person's verified number in the company, or null. */
export async function verifiedPhone(organizationId: string, userId: string): Promise<string | null> {
  const row = await prisma.memberPhone.findUnique({ where: { organizationId_userId: { organizationId, userId } }, select: { e164: true, verifiedAt: true } });
  return row?.e164 && row.verifiedAt ? row.e164 : null;
}

/** Whether SMS can go out for the company now (no reason) – for the person's own page and the delivery run. */
export async function smsReadiness(organizationId: string): Promise<{ ready: boolean; reason: string | null; settings: NoticeSettings }> {
  const settings = await noticeSettings(organizationId);
  const blocked = await smsBlockedReason(organizationId);
  if (blocked) return { ready: false, reason: blocked, settings };
  const row = await smsKeyRow(organizationId, settings.smsProvider);
  const problem = smsProblem({ on: settings.smsOn, keyStored: Boolean(row), sender: settings.smsSender, username: settings.smsUsername, provider: settings.smsProvider });
  return { ready: !problem, reason: problem, settings };
}

// ---------- the company's page (admin) ----------

export type SmsLogRow = { id: string; at: string; kind: string; recipient: string; status: string; parts: number; test: boolean };
export type CompanyNoticeView = {
  sms: {
    on: boolean; provider: SmsProviderId; username: string; sender: string; testMode: boolean; cap: number;
    key: { hint: string; savedAt: string } | null; problem: string | null; blocked: string | null;
    check: { status: string | null; message: string | null; at: string | null };
    usage: CapState; receiptUrl: string | null; receiptPerMessage: boolean; ownPhoneVerified: boolean;
    updatedAt: string | null; updatedBy: string | null;
  };
  allowed: AllowedMap;
  members: { userId: string; name: string; verified: boolean; sms: boolean }[];
  log: SmsLogRow[];
};

export async function companyNoticeView(organizationId: string, viewerId: string, now = new Date()): Promise<CompanyNoticeView> {
  const settings = await noticeSettings(organizationId);
  const [row, blocked, used, members, phones, log] = await Promise.all([
    smsKeyRow(organizationId, settings.smsProvider), smsBlockedReason(organizationId), monthUsage(organizationId, now),
    prisma.organizationMember.findMany({ where: { organizationId, isActive: true, user: { isActive: true } }, orderBy: { createdAt: "asc" }, take: 500, select: { userId: true, user: { select: { name: true, email: true } } } }),
    prisma.memberPhone.findMany({ where: { organizationId, verifiedAt: { not: null }, e164: { not: null } }, select: { userId: true } }),
    prisma.noticeDelivery.findMany({ where: { organizationId, channel: SMS_CHANNEL, createdAt: { gte: new Date(now.getTime() - 30 * 86_400_000) } }, orderBy: { createdAt: "desc" }, take: 200,
      select: { id: true, createdAt: true, key: true, userId: true, status: true, parts: true, test: true } }),
  ]);
  const verified = new Set(phones.map((phone) => phone.userId));
  const smsChoice = new Set((await prisma.noticePreference.findMany({ where: { userId: { in: members.map((member) => member.userId) }, sms: true }, select: { userId: true } })).map((row) => row.userId));
  const names = new Map(members.map((member) => [member.userId, member.user.name?.trim() || member.user.email]));
  return {
    sms: {
      on: settings.smsOn, provider: settings.smsProvider, username: settings.smsUsername, sender: settings.smsSender, testMode: settings.smsTestMode, cap: settings.smsMonthlyCap,
      key: row ? { hint: row.displayHint, savedAt: row.updatedAt.toISOString() } : null,
      problem: settings.smsOn ? smsProblem({ on: true, keyStored: Boolean(row), sender: settings.smsSender, username: settings.smsUsername, provider: settings.smsProvider }) : null,
      blocked, check: { status: settings.checkStatus, message: settings.checkMessage, at: settings.checkedAt?.toISOString() ?? null },
      usage: capState(used, settings.smsMonthlyCap), receiptUrl: settings.receiptToken ? absoluteUrl(`/api/sms/receipt?org=${encodeURIComponent(organizationId)}&t=${encodeURIComponent(settings.receiptToken)}`) : null,
      receiptPerMessage: SMS_RECEIPT_PER_MESSAGE[settings.smsProvider], ownPhoneVerified: verified.has(viewerId),
      updatedAt: settings.updatedAt?.toISOString() ?? null, updatedBy: settings.updatedBy,
    },
    allowed: allowedTable(settings.allowed),
    // An admin sees only whether a person has a verified number – never the number.
    members: members.map((member) => ({ userId: member.userId, name: names.get(member.userId) ?? "", verified: verified.has(member.userId), sms: smsChoice.has(member.userId) })),
    log: log.map((entry) => ({ id: entry.id, at: entry.createdAt.toISOString(), kind: smsLogKind(entry.key), recipient: names.get(entry.userId) ?? "Tidigare medarbetare", status: entry.status ?? "queued", parts: entry.parts ?? 0, test: entry.test })),
  };
}

export class SmsSettingsError extends Error {}

const event = (organizationId: string, actorId: string, action: string, detail: string) =>
  prisma.administrationEvent.create({ data: { actorId, organizationId, action, detail: detail.slice(0, 1000) } });

/**
 * Saves the admin's choices (the caller has checked session, company, admin role, Origin and – for a pasted key – a fresh
 * sign-in): the switch, the provider, the account name, the sender, test mode and the key, sealed with the company's own data
 * key and replacing the provider's earlier key. Every change is in the company's history, never a key's value.
 */
export async function saveSmsSettings(organizationId: string, actor: { userId: string; label: string }, input: Extract<SmsSettingsInput, { action: "save" }>) {
  const sender = input.sender.trim();
  if (sender && !validSender(sender)) throw new SmsSettingsError(`Avsändaren ser fel ut. ${SENDER_HINT}`);
  const secret = input.secret?.trim() ?? "";
  if (secret && (secret.length < 8 || /\s/.test(secret))) throw new SmsSettingsError("Nyckeln ser fel ut. Klistra in den som den står hos leverantören.");
  const username = SMS_USERNAME_LABEL[input.provider] ? input.username.trim() : "";
  const before = await noticeSettings(organizationId);
  const lines: string[] = [];
  await prisma.$transaction(async (tx) => {
    if (secret || input.removeKey) {
      const old = await tx.integrationKey.findMany({ where: { organizationId, kind: "EXTERNAL", provider: smsKeyProvider(input.provider), revokedAt: null }, select: { id: true } });
      if (old.length) await tx.integrationKey.updateMany({ where: { id: { in: old.map((row) => row.id) } }, data: { revokedAt: new Date(), revokedById: actor.userId, encryptedValue: null } });
      if (old.length && !secret) lines.push(`tog bort nyckeln för ${SMS_PROVIDER_LABEL[input.provider]}`);
    }
    if (secret) {
      const id = randomBytes(12).toString("hex");
      await tx.integrationKey.create({ data: { id, organizationId, kind: "EXTERNAL", name: SMS_KEY_NAME, provider: smsKeyProvider(input.provider), displayHint: externalHint(secret), encryptedValue: await sealCompanyKey(organizationId, id, secret, tx), createdById: actor.userId } });
      lines.push(`lade in en ny nyckel för ${SMS_PROVIDER_LABEL[input.provider]}`);
    }
  });
  if (input.on !== before.smsOn) lines.unshift(input.on ? "slog på SMS" : "stängde av SMS");
  if (input.provider !== before.smsProvider) lines.push(`valde ${SMS_PROVIDER_LABEL[input.provider]}`);
  if (username !== before.smsUsername) lines.push("ändrade kontonamnet hos leverantören");
  if (sender !== before.smsSender) lines.push(`avsändare ${sender || "(tom)"}`);
  if (input.testMode !== before.smsTestMode) lines.push(input.testMode ? "slog på testläget" : "stängde av testläget (notiserna skickas på riktigt)");
  const fresh = Boolean(secret) || input.provider !== before.smsProvider || username !== before.smsUsername;
  await writeSettings(organizationId, {
    smsOn: input.on, smsProvider: input.provider, smsUsername: username, smsSender: sender, smsTestMode: input.testMode, updatedBy: actor.label,
    ...(fresh ? { checkStatus: null, checkMessage: null, checkedAt: null } : {}),
  });
  if (lines.length) await event(organizationId, actor.userId, "sms_settings", `SMS: ${lines.join(", ")}.`);
}

/** Kontrollera: the provider's own check where it has one (46elks); the result is kept for the card's status and logged. */
export async function checkSms(organizationId: string, actor: { userId: string }, fetchImpl?: FetchLike): Promise<{ ok: boolean | null; message: string }> {
  const settings = await noticeSettings(organizationId);
  const blocked = await smsBlockedReason(organizationId);
  let result: { ok: boolean | null; message: string };
  if (blocked) result = { ok: false, message: blocked };
  else {
    const keys = await credentials(settings).catch(() => null);
    if (!keys) result = { ok: false, message: `Nyckeln till ${SMS_PROVIDER_LABEL[settings.smsProvider]} saknas.` };
    else if (SMS_USERNAME_LABEL[settings.smsProvider] && !keys.username) result = { ok: false, message: `${SMS_USERNAME_LABEL[settings.smsProvider]} saknas.` };
    else result = await smsProvider(settings.smsProvider, keys, fetchImpl).check();
  }
  await writeSettings(organizationId, { checkStatus: result.ok === null ? null : result.ok ? "ok" : "failed", checkMessage: result.message.slice(0, 300), checkedAt: new Date() });
  await event(organizationId, actor.userId, "sms_check", `${result.ok ? "OK" : result.ok === null ? "Kan inte provas" : "Fel"}: Kontrollera SMS — ${result.message}`);
  return result;
}

/** Skicka test-SMS: to the admin's own verified number in this company, always a real SMS (counted against the cap) and logged. */
export async function sendTestSms(organizationId: string, actor: { userId: string }, fetchImpl?: FetchLike): Promise<{ ok: boolean; message: string }> {
  const to = await verifiedPhone(organizationId, actor.userId);
  if (!to) return { ok: false, message: "Verifiera ditt eget mobilnummer under Mina inställningar › Notiser först." };
  const outcome = await sendCompanySms({ organizationId, to, message: testSmsText(publicInstance().name), purpose: "test", fetchImpl });
  if (outcome.ok || outcome.reason === "error") await recordSms({ organizationId, userId: actor.userId, key: `SMS_TEST:${Date.now()}`, outcome });
  const message = outcome.ok ? `Test-SMS skickat till ditt nummer (${outcome.parts} ${outcome.parts === 1 ? "del" : "delar"}).` : outcome.message;
  await event(organizationId, actor.userId, "sms_test", `${outcome.ok ? "OK" : "Fel"}: Skicka test-SMS — ${message}`);
  return { ok: outcome.ok, message };
}

export async function saveSmsCap(organizationId: string, actor: { userId: string; label: string }, cap: number) {
  const before = await noticeSettings(organizationId);
  if (before.smsMonthlyCap === cap) return;
  await writeSettings(organizationId, { smsMonthlyCap: cap, updatedBy: actor.label, capWarnedMonth: null, capWarnedLevel: 0 });
  await event(organizationId, actor.userId, "sms_settings", `SMS: månadens tak ${before.smsMonthlyCap} → ${cap} SMS-delar.`);
}

/** Vilka händelser: what the company allows per kind and channel; unknown kinds and channels are refused. */
export async function saveAllowed(organizationId: string, actor: { userId: string; label: string }, allowed: Record<string, string[]>) {
  const unknown = Object.keys(allowed).find((kind) => !COMPANY_KIND_KEYS.includes(kind as never));
  if (unknown) throw new SmsSettingsError("Den sortens notiser finns inte för företaget.");
  const before = await noticeSettings(organizationId);
  const next: AllowedMap = { ...allowedTable(before.allowed) };
  for (const [kind, channels] of Object.entries(allowed)) next[kind] = RULE_CHANNELS.filter((channel) => channels.includes(channel));
  await writeSettings(organizationId, { allowed: next, updatedBy: actor.label });
  const changed = COMPANY_KIND_KEYS.filter((kind) => JSON.stringify(allowedTable(before.allowed)[kind]) !== JSON.stringify(next[kind]));
  if (changed.length) await event(organizationId, actor.userId, "notice_rules", `Notiser: ändrade vad som får skickas för ${changed.length} ${changed.length === 1 ? "sort" : "sorter"}.`);
}
