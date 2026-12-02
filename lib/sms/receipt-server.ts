import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";
import { smsProvider } from "@/lib/sms/providers";
import type { SmsWebhookRequest } from "@/lib/sms/providers/types";
import { SMS_CHANNEL } from "@/lib/sms/settings";
import { noticeSettings } from "@/lib/sms/server";

/**
 * Leveransrapporter (2026-12-01): the provider calls /api/sms/receipt?org=<företag>&t=<token> – the token is random per
 * company (OrganizationNoticeSettings.receiptToken) and compared in constant time, so only the company's own provider (which got
 * the address with the SMS, or in its control panel) can report. A report only moves an SMS of that company, sent within a week,
 * to delivered or failed; it never creates anything, and nothing of the request is logged.
 */
const sameToken = (given: string, stored: string) => {
  const a = Buffer.from(given, "utf8");
  const b = Buffer.from(stored, "utf8");
  return stored.length > 0 && a.length === b.length && timingSafeEqual(a, b);
};

export async function applyReceipt(organizationId: string, token: string, request: SmsWebhookRequest, now = new Date()): Promise<"ok" | "denied" | "ignored"> {
  if (!organizationId || !token || organizationId.length > 64 || token.length > 128) return "denied";
  const settings = await noticeSettings(organizationId);
  if (!sameToken(token, settings.receiptToken)) return "denied";
  // The adapter only reads the request; the key is not needed for that.
  const receipt = smsProvider(settings.smsProvider, { username: "", secret: "" }).parseReceipt(request);
  if (!receipt) return "ignored";
  await prisma.noticeDelivery.updateMany({
    where: { organizationId, channel: SMS_CHANNEL, providerRef: receipt.id.slice(0, 120), createdAt: { gte: new Date(now.getTime() - 7 * 86_400_000) }, NOT: { status: receipt.status } },
    data: { status: receipt.status },
  });
  return "ok";
}
