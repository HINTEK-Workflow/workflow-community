import { randomBytes } from "node:crypto";
import { basicAuth, call, jsonOf, providerFailure, record, str, webhookFields, type FetchLike, type SmsCheck, type SmsCredentials, type SmsProvider, type SmsReceipt, type SmsSendInput, type SmsSendResult, type SmsWebhookRequest } from "@/lib/sms/providers/types";
import { countSms } from "@/lib/sms/segments";

/**
 * proSMS (Compaya A/S, Köpenhamn; svensk webbplats prosms.se). OBS – OKLART: proSMS egen dokumentation (docs.prosms.se, en
 * Postman-sida) gick inte att läsa 2026-12-01. Adaptern följer därför Compayas dokumenterade API för systertjänsten CPSMS
 * (https://api.cpsms.dk/documentation/index.html, läst 2026-12-01), som proSMS enligt allt att döma delar:
 * - Skicka: POST <bas>/v2/send, Basic auth med användarnamn och API-nyckel, JSON `{ to, message, from, dlr_url?, reference? }`.
 *   Svar `{ success: [ { to, cost, smsAmount } ] }` eller `{ error: { code, message } }`; 402 = saldot räcker inte.
 * - Leveransrapport: GET till `dlr_url` med `?status=<kod>&receiver=<nummer>` tillagt; 1 levererat, 2 misslyckat,
 *   4 i kö hos operatören, 8 avbrutet. Svaret har inget meddelande-id, så Workflow lägger sin egen referens (`wf_ref`) i
 *   `dlr_url` och skickar samma som `reference`.
 * OKLART och måste bekräftas med proSMS innan skarp användning: basadressen `https://api.prosms.se` (antagen efter
 * api.cpsms.dk), och om autentiseringen är Basic (Compaya) eller en API-nyckel som Bearer/X-Api-Key (som Make.com:s
 * AI-genererade sida påstår). Inget testläge och inget kontrollanrop används.
 */
export const PROSMS_API = "https://api.prosms.se/v2";
const LABEL = "proSMS";

export function proSms(credentials: SmsCredentials, fetchImpl: FetchLike = fetch as unknown as FetchLike): SmsProvider {
  return {
    id: "prosms",
    async send(input: SmsSendInput): Promise<SmsSendResult> {
      const reference = `wf${randomBytes(9).toString("hex")}`;
      const payload: Record<string, unknown> = { to: input.to.replace(/^\+/, ""), message: input.message, from: input.from, reference };
      if (input.receiptUrl) {
        const url = new URL(input.receiptUrl);
        url.searchParams.set("wf_ref", reference);
        payload.dlr_url = url.toString();
      }
      const answer = await call(fetchImpl, `${PROSMS_API}/send`, {
        method: "POST", headers: { Authorization: basicAuth(credentials.username, credentials.secret), "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(payload),
      });
      if (!answer.ok) throw providerFailure(LABEL, answer.status);
      const body = record(jsonOf(answer.text));
      const success = Array.isArray(body.success) ? record(body.success[0]) : null;
      if (!success) throw providerFailure(LABEL, body.error ? 400 : 502);
      const amount = Number(success.smsAmount);
      return { id: reference, parts: Number.isFinite(amount) && amount > 0 ? amount : countSms(input.message).parts, status: "queued" };
    },
    parseReceipt(request: SmsWebhookRequest): SmsReceipt | null {
      const fields = { ...Object.fromEntries(request.query), ...webhookFields(request) };
      const id = str(fields.wf_ref);
      const status = str(fields.status);
      if (!id) return null;
      if (status === "1") return { id, status: "delivered" };
      if (status === "2" || status === "8") return { id, status: "failed" };
      return null;
    },
    async check(): Promise<SmsCheck> {
      return { ok: null, message: "proSMS kan inte provas utan att skicka. Använd Skicka test-SMS." };
    },
  };
}
