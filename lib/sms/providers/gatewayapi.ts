import { call, jsonOf, providerFailure, record, str, webhookFields, type FetchLike, type SmsCheck, type SmsCredentials, type SmsProvider, type SmsReceipt, type SmsReply, type SmsSendInput, type SmsSendResult, type SmsWebhookRequest } from "@/lib/sms/providers/types";
import { countSms } from "@/lib/sms/segments";

/**
 * GatewayAPI (ONLINECITY.IO ApS, Danmark), the Messaging API on the EU platform. Källor, lästa 2026-12-01:
 * https://gatewayapi.com/docs/message/overview/ (rekommenderas för nya kunder; det äldre REST-API:t /rest/mtsms fasas ut),
 * https://gatewayapi.com/docs/states/, https://gatewayapi.com/docs/webhooks/.
 * - Skicka: POST https://messaging.gatewayapi.eu/mobile/single, `Authorization: Token <API-token>`, JSON
 *   `{ sender, message, recipient, reference }` där `recipient` är numret som siffror utan plustecken. Svar `{ msg_id, recipient, reference }`.
 * - Leveransrapport: webhook som ställs in i GatewayAPI:s kontrollpanel (inte per meddelande): `{ event_id, timestamp,
 *   event_type: "message.status.sms", event: { msg_id, recipient, reference, status, status_at, error } }`. Slutliga lägen:
 *   DELIVERED, EXPIRED, UNDELIVERABLE, ACCEPTED, REJECTED, SKIPPED; ENROUTE, SCHEDULED, BUFFERED är på väg.
 *   ACCEPTED ("operatören tog emot för mottagarens räkning") räknas här som levererat.
 * - Inkommande SMS: `event_type: "user-message.text.sms"`, `event: { sender, content: { message } }`.
 * - Svaret anger inte antal delar; de räknas här (lib/sms/segments.ts).
 * OKLART: inget testläge och inget kontrollanrop för Messaging API i dokumentationen; webhookens signatur (`Signature: v1=<hex>`,
 * HMAC-SHA-256 med webhookens hemlighet) kontrolleras inte ännu – adressens slumpade token gör det i stället.
 * Den äldre formen (`{ id, status }`) läses också, om företaget använder det äldre REST-API:ts webhook.
 */
export const GATEWAYAPI_EU = "https://messaging.gatewayapi.eu";
const LABEL = "GatewayAPI";
const DELIVERED = new Set(["DELIVERED", "ACCEPTED"]);
const FAILED = new Set(["EXPIRED", "UNDELIVERABLE", "REJECTED", "SKIPPED"]);

export function gatewayApi(credentials: SmsCredentials, fetchImpl: FetchLike = fetch as unknown as FetchLike): SmsProvider {
  return {
    id: "gatewayapi",
    async send(input: SmsSendInput): Promise<SmsSendResult> {
      const reference = `wf${Date.now().toString(36)}`;
      const answer = await call(fetchImpl, `${GATEWAYAPI_EU}/mobile/single`, {
        method: "POST", headers: { Authorization: `Token ${credentials.secret}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ sender: input.from, message: input.message, recipient: Number(input.to.replace(/^\+/, "")), reference }),
      });
      if (!answer.ok) throw providerFailure(LABEL, answer.status);
      const id = str(record(jsonOf(answer.text)).msg_id);
      if (!id) throw providerFailure(LABEL, 502);
      return { id, parts: countSms(input.message).parts, status: "queued" };
    },
    parseReceipt(request: SmsWebhookRequest): SmsReceipt | null {
      const fields = webhookFields(request);
      const event = fields.event_type === "message.status.sms" ? record(fields.event) : fields.event_type ? null : fields;
      if (!event) return null;
      const id = str(event.msg_id) || str(event.id);
      const status = str(event.status).toUpperCase();
      if (!id) return null;
      if (DELIVERED.has(status)) return { id, status: "delivered" };
      if (FAILED.has(status)) return { id, status: "failed" };
      return null;
    },
    parseReply(request: SmsWebhookRequest): SmsReply | null {
      const fields = webhookFields(request);
      if (fields.event_type !== "user-message.text.sms") return null;
      const event = record(fields.event);
      const from = str(event.sender);
      return from ? { from: from.startsWith("+") ? from : `+${from}`, text: str(record(event.content).message) } : null;
    },
    async check(): Promise<SmsCheck> {
      return { ok: null, message: "GatewayAPI har inget sätt att pröva nyckeln utan att skicka. Använd Skicka test-SMS." };
    },
  };
}
