import assert from "node:assert/strict";
import { test } from "node:test";
import { createOnce, type PendingCreate } from "../lib/workflow/create-once";
import { IDEMPOTENCY_TEXT } from "../lib/security/idempotency-text";

// Ett nytt dokument sparas en gång (granskningen 2026-12-23): an invoice basis was made twice when the answer to the first save was lost.
type Sent = { url: string; body: string; key: string };
const recorder = (answers: (() => unknown)[]) => {
  const sent: Sent[] = [];
  const send = async <T,>(url: string, init: RequestInit) => {
    sent.push({ url, body: String(init.body), key: (init.headers as Record<string, string>)["Idempotency-Key"] });
    return answers.shift()!() as T;
  };
  return { sent, send };
};
const fail = (status: number | undefined, message = "fel") => () => { throw Object.assign(new Error(message), { status }); };

test("after a lost answer the first request is sent again with its key, whatever has been typed since", async () => {
  const slot: { current: PendingCreate | null } = { current: null };
  const { sent, send } = recorder([fail(undefined), fail(502), fail(409, IDEMPOTENCY_TEXT.busy), () => ({ id: "1" })]);
  await assert.rejects(createOnce(slot, "/api/x", { title: "A" }, send));
  await assert.rejects(createOnce(slot, "/api/x", { title: "AB" }, send));
  await assert.rejects(createOnce(slot, "/api/x", { title: "ABC" }, send));
  assert.deepEqual(await createOnce(slot, "/api/x", { title: "ABCD" }, send), { answer: { id: "1" }, repeated: true });
  assert.equal(new Set(sent.map((item) => item.key)).size, 1, "one key for the one document");
  assert.deepEqual([...new Set(sent.map((item) => item.body))], ['{"title":"A"}']);
  assert.equal(slot.current, null);
});

test("a refused request made nothing, so the next one is new", async () => {
  const slot: { current: PendingCreate | null } = { current: null };
  const { sent, send } = recorder([fail(400), () => ({ id: "1" })]);
  await assert.rejects(createOnce(slot, "/api/x", { title: "" }, send));
  assert.deepEqual(await createOnce(slot, "/api/x", { title: "A" }, send), { answer: { id: "1" }, repeated: false });
  assert.notEqual(sent[0].key, sent[1].key);
  assert.equal(sent[1].body, '{"title":"A"}');
});
