import assert from "node:assert/strict";
import test from "node:test";
import { elks46 } from "../lib/sms/providers/elks46";
import { genericMobile } from "../lib/sms/providers/generic";
import { gatewayApi } from "../lib/sms/providers/gatewayapi";
import { proSms } from "../lib/sms/providers/prosms";
import { SmsProviderError, type FetchLike, type SmsWebhookRequest } from "../lib/sms/providers/types";
import { isE164, normalizeE164 } from "../lib/sms/phone";
import { countSms, shortenToParts } from "../lib/sms/segments";
import { allowedChannels, allowedTable, capAllows, capState, capWarning, channelAllowed, smsKinds, smsProblem, smsWanted, validSender } from "../lib/sms/settings";
import { CODE_MAX_ATTEMPTS, CODE_TTL_MS, codeSendAllowed, hashCode, newCode, verifyCode, type CodeState } from "../lib/sms/verification";
import { smsLogKind } from "../lib/sms/log";
import { NOTICE_CHANNELS } from "../lib/workflow/notice-channels";
import { buildSmsNotice } from "../lib/workflow/notice-digest";
import { applyNoticeChange } from "../lib/workflow/notice-save-queue";
import type { TaskNotification } from "../lib/workflow/task-notifications";

// SMS som tredje kanal (2026-12-01). No test sends a real SMS: every adapter gets a fake fetch that records the request.

type Seen = { url: string; method?: string; headers: Record<string, string>; body?: string };
function fakeFetch(status: number, body: unknown): { fetch: FetchLike; seen: Seen[] } {
  const seen: Seen[] = [];
  const fetch: FetchLike = async (url, init) => {
    seen.push({ url, method: init?.method, headers: init?.headers ?? {}, body: init?.body });
    return { status, ok: status >= 200 && status < 300, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) };
  };
  return { fetch, seen };
}
const failingFetch: FetchLike = async () => { throw new Error("network down"); };
const hook = (contentType: string, body: string, query = ""): SmsWebhookRequest => ({ method: "POST", contentType, body, query: new URLSearchParams(query) });

test("46elks: form-encoded POST to /a1/sms with Basic auth, dontlog, the receipt address and dryrun; parts and status from the answer", async () => {
  const { fetch, seen } = fakeFetch(200, { id: "s70df", status: "created", parts: 2, cost: 5000, to: "+46700000000" });
  const result = await elks46({ username: "u123", secret: "p456" }, fetch).send({ to: "+46700000000", from: "Foretaget", message: "Hej", receiptUrl: "https://app.example/api/sms/receipt?org=o&t=t" });
  assert.deepEqual(result, { id: "s70df", parts: 2, status: "queued" });
  assert.equal(seen[0].url, "https://api.46elks.com/a1/sms");
  assert.equal(seen[0].method, "POST");
  assert.equal(seen[0].headers.Authorization, `Basic ${Buffer.from("u123:p456").toString("base64")}`);
  assert.equal(seen[0].headers["Content-Type"], "application/x-www-form-urlencoded");
  const form = new URLSearchParams(seen[0].body);
  assert.equal(form.get("from"), "Foretaget");
  assert.equal(form.get("to"), "+46700000000");
  assert.equal(form.get("message"), "Hej");
  assert.equal(form.get("dontlog"), "message", "the text is not kept in 46elks' history");
  assert.equal(form.get("whendelivered"), "https://app.example/api/sms/receipt?org=o&t=t");
  assert.equal(form.get("dryrun"), null);

  const dry = fakeFetch(200, { status: "created", parts: 1, estimated_cost: 5200 });
  const tried = await elks46({ username: "u", secret: "p" }, dry.fetch).send({ to: "+46700000000", from: "Foretaget", message: "Hej", dryRun: true });
  assert.equal(new URLSearchParams(dry.seen[0].body).get("dryrun"), "yes");
  assert.match(tried.id, /^dryrun-/);
  assert.equal(tried.status, "queued");
});

test("46elks: receipts, replies and Kontrollera (GET /a1/me); a refusal is our own words, never the provider's text", async () => {
  const provider = elks46({ username: "u", secret: "p" }, fakeFetch(401, "Invalid credentials for +46700000000").fetch);
  assert.deepEqual(provider.parseReceipt(hook("application/x-www-form-urlencoded", "id=s1&status=delivered&delivered=2026-12-01T10%3A00%3A00")), { id: "s1", status: "delivered" });
  assert.deepEqual(provider.parseReceipt(hook("application/x-www-form-urlencoded", "id=s1&status=failed")), { id: "s1", status: "failed" });
  assert.equal(provider.parseReceipt(hook("application/x-www-form-urlencoded", "id=s1&status=sent")), null, "on its way is not a receipt");
  assert.equal(provider.parseReceipt(hook("application/x-www-form-urlencoded", "status=delivered")), null);
  assert.deepEqual(provider.parseReply?.(hook("application/x-www-form-urlencoded", "from=%2B46700000000&to=%2B46766000000&message=OK&id=s2&direction=incoming")), { from: "+46700000000", text: "OK" });
  await assert.rejects(() => provider.send({ to: "+46700000000", from: "X1", message: "Hej" }), (error: SmsProviderError) => {
    assert.equal(error.status, 401);
    assert.equal(error.message, "46elks godtar inte nyckeln.");
    assert.doesNotMatch(error.message, /\+46|Invalid/);
    return true;
  });
  const me = fakeFetch(200, { id: "u", balance: 100 });
  assert.deepEqual(await elks46({ username: "u", secret: "p" }, me.fetch).check(), { ok: true, message: "46elks godtar API-användaren och lösenordet." });
  assert.equal(me.seen[0].url, "https://api.46elks.com/a1/me");
  assert.equal(me.seen[0].method, "GET");
  assert.equal((await provider.check()).ok, false);
  await assert.rejects(() => elks46({ username: "u", secret: "p" }, failingFetch).send({ to: "+46700000000", from: "X1", message: "Hej" }), (error: SmsProviderError) => error.status === 0 && error.retryable);
});

test("Generic Mobile: JSON POST to /Message with a Bearer key, To as a list and DeliveryReportUrl; MessageId and the receipt's Status", async () => {
  const { fetch, seen } = fakeFetch(201, { MessageId: ["m-1"] });
  const provider = genericMobile({ username: "", secret: "key-abc" }, fetch);
  const result = await provider.send({ to: "+46701740605", from: "Alice", message: "Hej på dig", receiptUrl: "https://app.example/r" });
  assert.deepEqual(result, { id: "m-1", parts: 1, status: "queued" });
  assert.equal(seen[0].url, "https://api.genericmobile.se/SmsGateway/api/v1/Message");
  assert.equal(seen[0].headers.Authorization, "Bearer key-abc");
  assert.deepEqual(JSON.parse(seen[0].body!), { From: "Alice", To: ["+46701740605"], Text: "Hej på dig", DeliveryReportUrl: "https://app.example/r" });
  assert.deepEqual(provider.parseReceipt(hook("application/json", JSON.stringify({ MessageId: "m-1", StatusTime: "2026-12-01T10:00:00Z", Status: "Delivered" }))), { id: "m-1", status: "delivered" });
  assert.deepEqual(provider.parseReceipt(hook("application/json", JSON.stringify({ MessageId: "m-1", Status: "Failed", ErrorCode: 52, Reason: "Invalid destination number" }))), { id: "m-1", status: "failed" });
  assert.equal(provider.parseReceipt(hook("application/json", JSON.stringify({ MessageId: "m-1", Status: "Sending" }))), null);
  assert.equal((await provider.check()).ok, null, "no way to try the key without sending");
  await assert.rejects(() => genericMobile({ username: "", secret: "k" }, fakeFetch(429, {}).fetch).send({ to: "+46701740605", from: "A1", message: "x" }), (error: SmsProviderError) => error.retryable);
});

test("GatewayAPI: the EU Messaging API (/mobile/single) with a Token, recipient as digits; msg_id, status webhooks and incoming SMS", async () => {
  const { fetch, seen } = fakeFetch(200, { msg_id: "01JNN696A9E0WS89FPYGT15NBX", recipient: 46701234567, reference: "wf" });
  const provider = gatewayApi({ username: "", secret: "tok" }, fetch);
  const result = await provider.send({ to: "+46701234567", from: "ExampleSMS", message: "Larm" });
  assert.deepEqual(result, { id: "01JNN696A9E0WS89FPYGT15NBX", parts: 1, status: "queued" });
  assert.equal(seen[0].url, "https://messaging.gatewayapi.eu/mobile/single");
  assert.equal(seen[0].headers.Authorization, "Token tok");
  const body = JSON.parse(seen[0].body!);
  assert.equal(body.sender, "ExampleSMS");
  assert.equal(body.message, "Larm");
  assert.equal(body.recipient, 46701234567);
  assert.match(body.reference, /^wf/);
  const status = (value: string) => provider.parseReceipt(hook("application/json", JSON.stringify({ event_id: "e", timestamp: 1, event_type: "message.status.sms", event: { msg_id: "x1", status: value } })));
  assert.deepEqual(status("DELIVERED"), { id: "x1", status: "delivered" });
  assert.deepEqual(status("ACCEPTED"), { id: "x1", status: "delivered" });
  for (const failed of ["EXPIRED", "UNDELIVERABLE", "REJECTED", "SKIPPED"]) assert.deepEqual(status(failed), { id: "x1", status: "failed" }, failed);
  for (const onTheWay of ["ENROUTE", "BUFFERED", "SCHEDULED", "UNKNOWN"]) assert.equal(status(onTheWay), null, onTheWay);
  assert.deepEqual(provider.parseReceipt(hook("application/json", JSON.stringify({ id: 77, msisdn: 46701234567, status: "DELIVERED" }))), { id: "77", status: "delivered" }, "the older REST webhook");
  assert.deepEqual(provider.parseReply?.(hook("application/json", JSON.stringify({ event_type: "user-message.text.sms", event: { msg_id: "i", sender: "46701234567", content: { message: "OK" } } }))), { from: "+46701234567", text: "OK" });
  await assert.rejects(() => gatewayApi({ username: "", secret: "bad" }, fakeFetch(403, {}).fetch).send({ to: "+46701234567", from: "A1", message: "x" }), /GatewayAPI godtar inte nyckeln/);
});

test("proSMS (Compaya's documented API): Basic user:key, JSON to without the plus, our own reference in dlr_url; status codes 1/2/4/8", async () => {
  const { fetch, seen } = fakeFetch(200, { success: [{ to: "46701234567", cost: 1, smsAmount: 2 }] });
  const provider = proSms({ username: "user", secret: "apikey" }, fetch);
  const result = await provider.send({ to: "+46701234567", from: "Foretaget", message: "Hej", receiptUrl: "https://app.example/api/sms/receipt?org=o&t=t" });
  assert.equal(seen[0].url, "https://api.prosms.se/v2/send");
  assert.equal(seen[0].headers.Authorization, `Basic ${Buffer.from("user:apikey").toString("base64")}`);
  const body = JSON.parse(seen[0].body!);
  assert.equal(body.to, "46701234567");
  assert.equal(body.from, "Foretaget");
  assert.equal(body.reference, result.id);
  const dlr = new URL(body.dlr_url);
  assert.equal(dlr.searchParams.get("wf_ref"), result.id);
  assert.equal(dlr.searchParams.get("org"), "o");
  assert.equal(result.parts, 2);
  const receipt = (status: string) => provider.parseReceipt({ method: "GET", contentType: "", body: "", query: new URLSearchParams(`org=o&t=t&wf_ref=${result.id}&status=${status}&receiver=46701234567`) });
  assert.deepEqual(receipt("1"), { id: result.id, status: "delivered" });
  assert.deepEqual(receipt("2"), { id: result.id, status: "failed" });
  assert.deepEqual(receipt("8"), { id: result.id, status: "failed" });
  assert.equal(receipt("4"), null);
  await assert.rejects(() => proSms({ username: "u", secret: "k" }, fakeFetch(402, { error: { code: 402, message: "Not enough credit" } }).fetch).send({ to: "+46701234567", from: "A1", message: "x" }), /saknar saldo/);
  await assert.rejects(() => proSms({ username: "u", secret: "k" }, fakeFetch(200, { error: { code: 400, message: "bad" } }).fetch).send({ to: "+46701234567", from: "A1", message: "x" }), SmsProviderError);
});

test("E.164: Swedish numbers written every usual way become +46…; anything else is refused", () => {
  for (const written of ["070-123 45 67", "0701234567", "+46 70 123 45 67", "+46701234567", "0046701234567", "+46 (0)70-123 45 67", "(070) 123 45 67"])
    assert.equal(normalizeE164(written), "+46701234567", written);
  assert.equal(normalizeE164("+47 912 34 567"), "+4791234567");
  for (const wrong of ["", "abc", "12345", "46701234567", "+0701234567", "+46 70 123 45 67 89 01 23 45", "070-123 45 67 x", "++46701234567", null, undefined])
    assert.equal(normalizeE164(wrong as string), null, String(wrong));
  assert.ok(isE164("+46701234567"));
  assert.ok(!isE164("0701234567"));
});

test("SMS parts: GSM 160/153 with åäö, extension characters twice, UCS-2 70/67; one-part shortening stays GSM", () => {
  assert.deepEqual(countSms("Hej på dig, åäö ÅÄÖ é"), { encoding: "GSM", length: 21, parts: 1 });
  assert.equal(countSms("a".repeat(160)).parts, 1);
  assert.equal(countSms("a".repeat(161)).parts, 2);
  assert.equal(countSms("a".repeat(306)).parts, 2);
  assert.equal(countSms("a".repeat(307)).parts, 3);
  assert.equal(countSms("€".repeat(80)).length, 160);
  assert.equal(countSms("€".repeat(81)).parts, 2);
  assert.deepEqual(countSms("Larm 🔥"), { encoding: "UCS2", length: 7, parts: 1 });
  assert.equal(countSms("ş".repeat(71)).parts, 2);
  const short = shortenToParts("Ett långt larm ".repeat(30), 1);
  assert.equal(countSms(short).parts, 1);
  assert.equal(countSms(short).encoding, "GSM");
  assert.ok(short.endsWith("..."));
});

test("channels: SMS is the third channel; the company allows SMS only for Maskinlarm and Akuta arbetsordrar from the start", () => {
  assert.deepEqual([...NOTICE_CHANNELS], ["EMAIL", "PUSH", "SMS"]);
  assert.deepEqual(smsKinds({}), ["URGENT", "MACHINE_ALARM"]);
  assert.deepEqual(allowedChannels({}, "ASSIGNED"), ["EMAIL", "PUSH"]);
  assert.deepEqual(allowedChannels({}, "MACHINE_ALARM"), ["EMAIL", "PUSH", "SMS"]);
  assert.deepEqual(allowedChannels({ ASSIGNED: ["SMS", "EMAIL", "FAX"] }, "ASSIGNED"), ["EMAIL", "SMS"], "stored in the channels' order, unknown ones dropped");
  assert.deepEqual(allowedChannels({ MACHINE_ALARM: [] }, "MACHINE_ALARM"), [], "the company can turn every channel off");
  assert.deepEqual(allowedChannels({ SERVER_UPDATES: ["SMS"] }, "SERVER_UPDATES"), ["SMS"]);
  assert.deepEqual(allowedChannels({}, "SERVER_UPDATES"), ["EMAIL", "PUSH"], "a product kind is never SMS by default");
  assert.ok(!Object.keys(allowedTable({})).includes("NEWSLETTER_DRAFT"), "the product kinds are not the company's");
  assert.ok(channelAllowed(undefined, "DEADLINES", "EMAIL"), "no stored rules: e-mail and push as before");
  // The person's own kinds AND the company's SMS rule.
  assert.ok(smsWanted({ itemKinds: ["MACHINE_ALARM"], personKinds: ["MACHINE_ALARM"], companyAllowed: {} }));
  assert.ok(!smsWanted({ itemKinds: ["MACHINE_ALARM"], personKinds: ["URGENT"], companyAllowed: {} }), "not a kind the person chose");
  assert.ok(!smsWanted({ itemKinds: ["ASSIGNED"], personKinds: ["ASSIGNED"], companyAllowed: {} }), "not allowed by SMS from the start");
  assert.ok(smsWanted({ itemKinds: ["ASSIGNED"], personKinds: ["ASSIGNED"], companyAllowed: { ASSIGNED: ["SMS"] } }), "selectable by the company");
  assert.ok(!smsWanted({ itemKinds: ["URGENT", "DEADLINES"], personKinds: ["DEADLINES"], companyAllowed: {} }));
  assert.ok(smsWanted({ itemKinds: ["URGENT", "DEADLINES"], personKinds: ["URGENT", "DEADLINES"], companyAllowed: {} }));
});

test("the person's SMS choice is saved like the other choices", () => {
  assert.deepEqual(applyNoticeChange({ email: false, kinds: ["URGENT"], machineAlarmNight: false }, { kind: "sms", on: true }), { email: false, kinds: ["URGENT"], machineAlarmNight: false, sms: true });
});

test("sender and readiness: 2–11 letters and digits (no åäö) or an E.164 number; every missing part is said", () => {
  for (const good of ["HINTEK", "Foretaget1", "AB", "A1234567890", "+46766861234"]) assert.ok(validSender(good), good);
  for (const bad of ["", "A", "Företaget", "Mitt Företag", "123456", "ABCDEFGHIJKL", "+46", "0766861234"]) assert.ok(!validSender(bad), bad);
  assert.equal(smsProblem({ on: false, keyStored: true, sender: "HINTEK", username: "u", provider: "46elks" }), "SMS är avstängt för företaget.");
  assert.match(smsProblem({ on: true, keyStored: false, sender: "HINTEK", username: "u", provider: "46elks" })!, /Nyckeln till 46elks saknas/);
  assert.match(smsProblem({ on: true, keyStored: true, sender: "HINTEK", username: "", provider: "46elks" })!, /API-användare saknas/);
  assert.equal(smsProblem({ on: true, keyStored: true, sender: "HINTEK", username: "", provider: "generic" }), null, "Generic needs only the key");
  assert.match(smsProblem({ on: true, keyStored: true, sender: "Företaget", username: "", provider: "gatewayapi" })!, /Avsändaren/);
});

test("monthly cap: warnings at 80 % and 100 % once a month each, nothing past the cap, 0 stops everything", () => {
  assert.deepEqual(capState(0, 100), { used: 0, cap: 100, level: 0, blocked: false });
  assert.deepEqual(capState(79, 100), { used: 79, cap: 100, level: 0, blocked: false });
  assert.deepEqual(capState(80, 100), { used: 80, cap: 100, level: 80, blocked: false });
  assert.deepEqual(capState(100, 100), { used: 100, cap: 100, level: 100, blocked: true });
  assert.deepEqual(capState(0, 0), { used: 0, cap: 0, level: 100, blocked: true });
  assert.ok(capAllows(98, 2, 100));
  assert.ok(!capAllows(99, 2, 100), "a two-part SMS does not fit in the last part");
  assert.ok(!capAllows(0, 1, 0));
  assert.equal(capWarning(capState(85, 100), { month: null, level: 0 }, "2026-12"), 80);
  assert.equal(capWarning(capState(90, 100), { month: "2026-12", level: 80 }, "2026-12"), null, "once a month");
  assert.equal(capWarning(capState(100, 100), { month: "2026-12", level: 80 }, "2026-12"), 100, "100 % after 80 %");
  assert.equal(capWarning(capState(85, 100), { month: "2026-11", level: 100 }, "2026-12"), 80, "a new month warns again");
  assert.equal(capWarning(capState(10, 100), { month: null, level: 0 }, "2026-12"), null);
});

test("verification code: six digits, hashed with a salt, 10 minutes, five tries, one a minute and five a day", () => {
  for (let index = 0; index < 50; index++) assert.match(newCode(), /^\d{6}$/);
  const now = new Date("2026-12-01T10:00:00Z");
  const salt = "a1b2c3";
  const state: CodeState = { codeHash: hashCode("123456", salt), codeSalt: salt, codeExpiresAt: new Date(now.getTime() + CODE_TTL_MS), codeAttempts: 0, codesSent: 1, codeWindowAt: now, pendingE164: "+46701234567" };
  assert.notEqual(state.codeHash, "123456", "never the code itself");
  assert.notEqual(hashCode("123456", "other"), state.codeHash, "salted");
  assert.equal(verifyCode(state, "123456", now), "ok");
  assert.equal(verifyCode(state, " 123456 ", now), "ok");
  assert.equal(verifyCode(state, "654321", now), "wrong");
  assert.equal(verifyCode({ ...state, codeAttempts: CODE_MAX_ATTEMPTS - 1 }, "654321", now), "locked", "the fifth wrong try voids the code");
  assert.equal(verifyCode({ ...state, codeAttempts: CODE_MAX_ATTEMPTS }, "123456", now), "locked", "even the right code after five wrong");
  assert.equal(verifyCode(state, "123456", new Date(now.getTime() + CODE_TTL_MS + 1)), "expired");
  assert.equal(verifyCode({ ...state, pendingE164: null }, "123456", now), "none");
  assert.equal(verifyCode({ ...state, codeHash: null }, "123456", now), "none");
  // Rate limit.
  const fresh = codeSendAllowed({ codesSent: 0, codeWindowAt: null, codeExpiresAt: null }, now);
  assert.deepEqual(fresh, { ok: true, codesSent: 1, codeWindowAt: now });
  const tooSoon = codeSendAllowed({ codesSent: 1, codeWindowAt: now, codeExpiresAt: new Date(now.getTime() + CODE_TTL_MS) }, new Date(now.getTime() + 30_000));
  assert.equal(tooSoon.ok, false);
  const later = codeSendAllowed({ codesSent: 1, codeWindowAt: now, codeExpiresAt: new Date(now.getTime() + CODE_TTL_MS) }, new Date(now.getTime() + 61_000));
  assert.equal(later.ok && later.codesSent, 2);
  const five = codeSendAllowed({ codesSent: 5, codeWindowAt: now, codeExpiresAt: new Date(now.getTime() + CODE_TTL_MS) }, new Date(now.getTime() + 3_600_000));
  assert.equal(five.ok, false, "five a day");
  const nextDay = codeSendAllowed({ codesSent: 5, codeWindowAt: now, codeExpiresAt: new Date(now.getTime() + CODE_TTL_MS) }, new Date(now.getTime() + 25 * 3_600_000));
  assert.deepEqual(nextDay.ok && nextDay.codesSent, 1, "a new window");
});

test("the SMS text: one GSM part, the title and state, no typographic characters; the log reads the kind from the key only", () => {
  const item = { id: "MACHINE_ALARM:t1|s1", kind: "MACHINE_ALARM", title: "Pump 3 – överström “högt”", href: "/?view=workflow_task&id=t1", urgent: false, deadline: null, needsAction: true, dueDate: "2026-12-01", machineAlarm: { taskId: "t1" } } as unknown as TaskNotification;
  const text = buildSmsNotice({ organizationName: "Företaget AB", item }, "2026-12-01", "Workflow");
  assert.equal(countSms(text).encoding, "GSM", text);
  assert.equal(countSms(text).parts, 1);
  assert.match(text, /^Workflow: Pump 3 - överström "högt" - Automatisk arbetsorder/);
  assert.match(buildSmsNotice({ organizationName: "Företaget AB", item }, "2026-12-01", "Workflow", { showCompany: true }), /\(Företaget AB\)/);
  const long = buildSmsNotice({ organizationName: "X", item: { ...item, title: "Mycket lång rubrik ".repeat(20) } as TaskNotification }, "2026-12-01", "Workflow");
  assert.equal(countSms(long).parts, 1);
  assert.equal(smsLogKind("MACHINE_ALARM:t1|s1"), "Maskinlarm");
  assert.equal(smsLogKind("task-1|urgent|2026-12-01"), "Akut arbetsorder");
  assert.equal(smsLogKind("SMS_TEST:1764590000000"), "Test-SMS");
  assert.equal(smsLogKind("SMS_CODE:1764590000000"), "Verifieringskod");
  assert.equal(smsLogKind("ASSIGNED:t1:2026"), "Tilldelad");
  assert.equal(smsLogKind("x"), "Notis");
});
