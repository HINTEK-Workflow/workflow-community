/**
 * Leverantörsneutral SMS-koppling (2026-12-01): one interface, one adapter per provider (46elks, Generic Mobile,
 * GatewayAPI, proSMS), each written from the provider's own public documentation (the sources are in each adapter). The
 * company's own key is passed in; nothing here reads the database, and the network is the `fetch` given (the tests give a fake,
 * so no test ever sends a real SMS). Statuses are normalised to queued/sent/delivered/failed, numbers are E.164.
 *
 * An adapter never puts the key, the number or the provider's own error text in an error message – only the HTTP status and
 * our own Swedish words – so nothing secret reaches a log.
 */
export type SmsStatus = "queued" | "sent" | "delivered" | "failed";

/** The company's key: `username` where the provider has an account name (46elks API user, proSMS user), and the secret. */
export type SmsCredentials = { username: string; secret: string };

export type SmsSendInput = {
  /** E.164. */
  to: string;
  /** Alphanumeric sender (max 11) or an E.164 number. */
  from: string;
  message: string;
  /** Where the provider sends its delivery receipt, when it takes one per message. */
  receiptUrl?: string | null;
  /** The provider's own dry run (only where `supportsDryRun`): validated and counted, never sent. */
  dryRun?: boolean;
};
export type SmsSendResult = { id: string; parts: number; status: "queued" | "sent" | "failed" };

/** What a provider's webhook brought, read without trusting it (the route has already checked the company's token). */
export type SmsWebhookRequest = { method: string; contentType: string; body: string; query: URLSearchParams };
export type SmsReceipt = { id: string; status: "delivered" | "failed" };
export type SmsReply = { from: string; text: string };

/** Kontrollera: ok, refused, or null when the provider has no way to try a key without sending an SMS. */
export type SmsCheck = { ok: boolean | null; message: string };

export type FetchLike = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ status: number; ok: boolean; text(): Promise<string> }>;

export interface SmsProvider {
  id: string;
  send(input: SmsSendInput): Promise<SmsSendResult>;
  /** A delivery receipt, or null for an intermediate state or something that is not one. */
  parseReceipt(request: SmsWebhookRequest): SmsReceipt | null;
  parseReply?(request: SmsWebhookRequest): SmsReply | null;
  check(): Promise<SmsCheck>;
}

/** A refusal from the provider in our own words; `status` is the HTTP status (0 = no answer). */
export class SmsProviderError extends Error {
  constructor(message: string, readonly status: number, readonly retryable: boolean) { super(message); this.name = "SmsProviderError"; }
}

/** The provider's answer in plain Swedish – never its own text, which may echo the number or the message. */
export function providerFailure(label: string, status: number): SmsProviderError {
  if (status === 401 || status === 403) return new SmsProviderError(`${label} godtar inte nyckeln.`, status, false);
  if (status === 402) return new SmsProviderError(`${label} säger att kontot saknar saldo.`, status, false);
  if (status === 429) return new SmsProviderError(`${label} tar inte emot fler SMS just nu. Försök igen om en stund.`, status, true);
  if (status >= 500) return new SmsProviderError(`${label} har ett fel just nu. Försök igen senare.`, status, true);
  if (status === 0) return new SmsProviderError(`${label} svarade inte. Försök igen.`, 0, true);
  return new SmsProviderError(`${label} tog inte emot meddelandet (fel ${status}). Kontrollera avsändarnamnet och numret.`, status, false);
}

export const TIMEOUT_MS = 15_000;

/** One call with a time limit; a network error is a status 0 answer. */
export async function call(fetchImpl: FetchLike, url: string, init: { method: string; headers: Record<string, string>; body?: string }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal });
    return { status: response.status, ok: response.ok, text: await response.text().catch(() => "") };
  } catch {
    return { status: 0, ok: false, text: "" };
  } finally {
    clearTimeout(timer);
  }
}

export const basicAuth = (username: string, secret: string) => `Basic ${Buffer.from(`${username}:${secret}`, "utf8").toString("base64")}`;

export function jsonOf(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}
export const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});
export const str = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");

/** The webhook's fields: a form body, a JSON body or the address's own parameters. */
export function webhookFields(request: SmsWebhookRequest): Record<string, unknown> {
  const type = request.contentType.toLowerCase();
  if (type.includes("application/json")) return record(jsonOf(request.body));
  if (type.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(request.body));
  return Object.fromEntries(request.query);
}
