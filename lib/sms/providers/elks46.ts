import { basicAuth, call, jsonOf, providerFailure, record, str, webhookFields, type FetchLike, type SmsCheck, type SmsCredentials, type SmsProvider, type SmsReceipt, type SmsReply, type SmsSendInput, type SmsSendResult, type SmsWebhookRequest } from "@/lib/sms/providers/types";
import { countSms } from "@/lib/sms/segments";

/**
 * 46elks (46elks AB, Sverige). Källor, lästa 2026-12-01: https://46elks.se/docs/send-sms, https://46elks.com/docs/sms-delivery-reports,
 * https://46elks.com/docs/receive-sms, https://46elks.com/llms.txt (GET /a1/me).
 * - Skicka: POST https://api.46elks.com/a1/sms, Basic auth (API-användare + lösenord), formulärdata `from`, `to`, `message`,
 *   valfritt `whendelivered` (adress för leveransrapport), `dryrun` (validera utan att skicka) och `dontlog` (texten sparas inte
 *   i historiken). Svar JSON: `id`, `status` (created/sent/delivered/failed), `parts`; vid dryrun `estimated_cost` i stället för `cost`.
 * - Leveransrapport: POST, formulärdata `id`, `status` (sent/delivered/failed), `delivered`.
 * - Inkommande SMS (svar): POST, formulärdata `from`, `to`, `message`, `id`, `created`, `direction`.
 * - Kontrollera: GET https://api.46elks.com/a1/me (kontouppgifter) med samma Basic auth.
 * OKLART (inte uttryckligen i källorna): värdena `dryrun=yes` och `dontlog=message` – dokumentationen namnger parametrarna men
 * exemplen som visade värdena gick inte att läsa; "yes"/"message" är 46elks vanliga exempelvärden. Kontrolleras med ett provkonto.
 * Svar på dryrun saknar ibland `id`; då får utskicket ett eget id som börjar med "dryrun-".
 */
export const ELKS_API = "https://api.46elks.com/a1";
const LABEL = "46elks";

const sendStatus = (value: string): SmsSendResult["status"] => (value === "failed" ? "failed" : value === "sent" || value === "delivered" ? "sent" : "queued");

export function elks46(credentials: SmsCredentials, fetchImpl: FetchLike = fetch as unknown as FetchLike): SmsProvider {
  const auth = basicAuth(credentials.username, credentials.secret);
  return {
    id: "46elks",
    async send(input: SmsSendInput): Promise<SmsSendResult> {
      const form = new URLSearchParams({ from: input.from, to: input.to, message: input.message, dontlog: "message" });
      if (input.receiptUrl) form.set("whendelivered", input.receiptUrl);
      if (input.dryRun) form.set("dryrun", "yes");
      const answer = await call(fetchImpl, `${ELKS_API}/sms`, { method: "POST", headers: { Authorization: auth, "Content-Type": "application/x-www-form-urlencoded" }, body: form.toString() });
      if (!answer.ok) throw providerFailure(LABEL, answer.status);
      const body = record(jsonOf(answer.text));
      const parts = typeof body.parts === "number" && body.parts > 0 ? body.parts : countSms(input.message).parts;
      const id = str(body.id) || (input.dryRun ? `dryrun-${Date.now().toString(36)}` : "");
      if (!id) throw providerFailure(LABEL, 502);
      return { id, parts, status: input.dryRun ? "queued" : sendStatus(str(body.status)) };
    },
    parseReceipt(request: SmsWebhookRequest): SmsReceipt | null {
      const fields = webhookFields(request);
      const id = str(fields.id);
      const status = str(fields.status);
      if (!id || (status !== "delivered" && status !== "failed")) return null;
      return { id, status };
    },
    parseReply(request: SmsWebhookRequest): SmsReply | null {
      const fields = webhookFields(request);
      const from = str(fields.from);
      const text = str(fields.message);
      if (!from || str(fields.direction) === "outgoing") return null;
      return { from, text };
    },
    async check(): Promise<SmsCheck> {
      const answer = await call(fetchImpl, `${ELKS_API}/me`, { method: "GET", headers: { Authorization: auth } });
      if (answer.ok) return { ok: true, message: "46elks godtar API-användaren och lösenordet." };
      return { ok: false, message: providerFailure(LABEL, answer.status).message };
    },
  };
}
