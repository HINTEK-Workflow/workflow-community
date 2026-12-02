import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { publicInstance } from "@/lib/instance";
import { normalizeE164 } from "@/lib/sms/phone";
import { codeSmsText } from "@/lib/sms/settings";
import { recordSms, sendCompanySms, smsReadiness } from "@/lib/sms/server";
import type { FetchLike } from "@/lib/sms/providers/types";
import { CODE_MAX_ATTEMPTS, CODE_TTL_MS, VERIFY_MESSAGE, codeSendAllowed, hashCode, newCode, verifyCode } from "@/lib/sms/verification";

/**
 * Mitt mobilnummer (2026-12-01): the signed-in person's own number in their active company, entered under Mina
 * inställningar → Notiser and verified with a one-time code sent through the company's provider. Only the person reads or
 * changes it (their id from the session); an admin sees only whether it is verified. Nothing writes the number to a log.
 */
export type MyPhoneView = { number: string | null; verified: boolean; pending: string | null; smsReady: boolean; reason: string | null };

export async function myPhoneView(organizationId: string, userId: string): Promise<MyPhoneView> {
  const [row, readiness] = await Promise.all([
    prisma.memberPhone.findUnique({ where: { organizationId_userId: { organizationId, userId } }, select: { e164: true, verifiedAt: true, pendingE164: true, codeExpiresAt: true } }),
    smsReadiness(organizationId),
  ]);
  const pending = row?.pendingE164 && row.codeExpiresAt && row.codeExpiresAt.getTime() > Date.now() ? row.pendingE164 : null;
  return { number: row?.verifiedAt ? row.e164 : null, verified: Boolean(row?.verifiedAt && row.e164), pending, smsReady: readiness.ready, reason: readiness.reason };
}

export class PhoneError extends Error {}

/** Sends a code to the number the person gave; the number becomes theirs only when the code is entered. */
export async function startPhoneVerification(organizationId: string, userId: string, raw: string, options: { now?: Date; fetchImpl?: FetchLike } = {}) {
  const now = options.now ?? new Date();
  const e164 = normalizeE164(raw);
  if (!e164) throw new PhoneError("Numret ser fel ut. Skriv det som 070-123 45 67 eller +46 70 123 45 67.");
  const readiness = await smsReadiness(organizationId);
  if (!readiness.ready) throw new PhoneError(`SMS kan inte skickas i företaget just nu: ${readiness.reason}`);
  const existing = await prisma.memberPhone.findUnique({ where: { organizationId_userId: { organizationId, userId } } });
  const allowed = codeSendAllowed({ codesSent: existing?.codesSent ?? 0, codeWindowAt: existing?.codeWindowAt ?? null, codeExpiresAt: existing?.codeExpiresAt ?? null }, now);
  if (!allowed.ok) throw new PhoneError(allowed.reason);
  const code = newCode();
  const salt = randomBytes(16).toString("hex");
  const data = { pendingE164: e164, codeHash: hashCode(code, salt), codeSalt: salt, codeExpiresAt: new Date(now.getTime() + CODE_TTL_MS), codeAttempts: 0, codesSent: allowed.codesSent, codeWindowAt: allowed.codeWindowAt };
  // The try counts even when the SMS fails, so the limit cannot be walked around.
  await prisma.memberPhone.upsert({ where: { organizationId_userId: { organizationId, userId } }, create: { organizationId, userId, ...data }, update: data });
  const outcome = await sendCompanySms({ organizationId, to: e164, message: codeSmsText(publicInstance().name, code), purpose: "code", now, fetchImpl: options.fetchImpl });
  if (outcome.ok || outcome.reason === "error") await recordSms({ organizationId, userId, key: `SMS_CODE:${now.getTime()}`, outcome });
  if (!outcome.ok) {
    await prisma.memberPhone.update({ where: { organizationId_userId: { organizationId, userId } }, data: { codeHash: null, codeSalt: null } });
    throw new PhoneError(`Koden kunde inte skickas: ${outcome.message}`);
  }
}

/** The code the person entered: right in time makes the number theirs; wrong counts a try. */
export async function confirmPhoneVerification(organizationId: string, userId: string, code: string, now = new Date()) {
  const row = await prisma.memberPhone.findUnique({ where: { organizationId_userId: { organizationId, userId } } });
  if (!row) throw new PhoneError(VERIFY_MESSAGE.none);
  const result = verifyCode(row, code, now);
  if (result === "ok") {
    await prisma.memberPhone.update({ where: { id: row.id }, data: { e164: row.pendingE164, verifiedAt: now, pendingE164: null, codeHash: null, codeSalt: null, codeExpiresAt: null, codeAttempts: 0 } });
    return;
  }
  if (result === "wrong" || result === "locked") await prisma.memberPhone.update({ where: { id: row.id }, data: { codeAttempts: Math.min(row.codeAttempts + 1, CODE_MAX_ATTEMPTS) } });
  throw new PhoneError(VERIFY_MESSAGE[result]);
}

/** Tar bort numret: the person's number in the company goes; SMS stops for them there. */
export async function removePhone(organizationId: string, userId: string) {
  await prisma.memberPhone.deleteMany({ where: { organizationId, userId } });
}
