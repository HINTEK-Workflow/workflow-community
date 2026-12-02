import type { NoticeSms } from "@/lib/workflow/notice-delivery";
import { sendCompanySms, smsReadiness, verifiedPhone } from "@/lib/sms/server";

/**
 * SMS som tredje kanal i notices:send och machine:alarms (2026-12-01): the real channel – each company's own settings and
 * key, the person's verified number, and every SMS through sendCompanySms (storage mode, QA instance, cap, test mode).
 */
export const SMS_OFF: NoticeSms = {
  enabled: false,
  ready: async () => false,
  phone: async () => null,
  send: async () => ({ ok: false, reason: "off", message: "SMS är avstängt." }),
};

export function realNoticeSms(options: { enabled: boolean }): NoticeSms {
  if (!options.enabled) return SMS_OFF;
  return {
    enabled: true,
    ready: async (organizationId) => (await smsReadiness(organizationId)).ready,
    phone: verifiedPhone,
    send: async ({ organizationId, to, message }) => sendCompanySms({ organizationId, to, message, purpose: "notice" }),
  };
}
