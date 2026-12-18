import { call, jsonOf, providerFailure, record, str, webhookFields, type FetchLike, type SmsCheck, type SmsCredentials, type SmsProvider, type SmsReceipt, type SmsSendInput, type SmsSendResult, type SmsWebhookRequest } from "@/lib/sms/providers/types";
import { countSms } from "@/lib/sms/segments";

/**
 * Generic Mobile (Sverige), Message API. Källa, läst 2026-12-01: https://docs.generic.se/messageapi.
 * - Skicka: POST https://api.genericmobile.se/SmsGateway/api/v1/Message, `Authorization: Bearer <API-nyckel>` (rekommenderat;
 *   Basic är äldre), JSON `{ From, To: [ … ], Text, DeliveryReportUrl? }`. Svar 201 med `MessageId` (en lista, ett id per
 *   mottagare i samma ordning som `To`). 429 över 40 meddelanden per sekund.
 * - Leveransrapport: POST JSON `{ MessageId, StatusTime, Status, ErrorCode?, Reason? }`, `Status` Sending → Sent → Delivered
 *   eller Failed. Omförsök i cirka 30 minuter; svara 200.
 * - Svaret anger inte antal delar; de räknas här (lib/sms/segments.ts).
 * OKLART: inget testläge eller kontrollanrop finns i dokumentationen, så Kontrollera säger att nyckeln provas med Skicka test-SMS.
 * Svar på SMS (Inkorg, Dynamic Answer) beskrivs på andra sidor och är inte byggt här.
 */
export const GENERIC_API = "https://api.genericmobile.se/SmsGateway/api/v1";
const LABEL = "Generic Mobile";

export function genericMobile(credentials: SmsCredentials, fetchImpl: FetchLike = fetch as unknown as FetchLike): SmsProvider {
  return {
    id: "generic",
    async send(input: SmsSendInput): Promise<SmsSendResult> {
      const payload: Record<string, unknown> = { From: input.from, To: [input.to], Text: input.message };
      if (input.receiptUrl) payload.DeliveryReportUrl = input.receiptUrl;
      const answer = await call(fetchImpl, `${GENERIC_API}/Message`, {
        method: "POST", headers: { Authorization: `Bearer ${credentials.secret}`, "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(payload),
      });
      if (!answer.ok) throw providerFailure(LABEL, answer.status);
      const ids = record(jsonOf(answer.text)).MessageId;
      const id = Array.isArray(ids) ? str(ids[0]) : str(ids);
      if (!id) throw providerFailure(LABEL, 502);
      return { id, parts: countSms(input.message).parts, status: "queued" };
    },
    parseReceipt(request: SmsWebhookRequest): SmsReceipt | null {
      const fields = webhookFields(request);
      const id = str(fields.MessageId);
      const status = str(fields.Status);
      if (!id) return null;
      if (status === "Delivered") return { id, status: "delivered" };
      if (status === "Failed") return { id, status: "failed" };
      return null;
    },
    async check(): Promise<SmsCheck> {
      return { ok: null, message: "Generic Mobile har inget sätt att pröva nyckeln utan att skicka. Använd Skicka test-SMS." };
    },
  };
}
