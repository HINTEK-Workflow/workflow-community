// HINTEGO öppnar sidor och läser bilder i arbetet (ärende #71, 2026-12-14): the pure rules, and where the chat uses them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { chooseRecord, readOpenRequest, recordHref, type FoundRecord } from "../lib/ai/open-request";
import { dropRunPhoto, keepRunPhoto, missesPhoto, PHOTO_MARK, readRunPhoto, runPhotoData, withoutPhotos, withPhoto } from "../lib/agent-runs/photo";
import { safeLocalPath } from "../lib/security/safe-return";

test("the person's own words name a page or a record; everything else is an ordinary message", () => {
  const view = (text: string) => { const read = readOpenRequest(text); return read?.kind === "view" ? [read.target.href, read.answer] : read; };
  assert.deepEqual(view("visa mina försenade jobb"), ["/?view=tasks&type=all&filter=overdue&scope=mine", true], "the list opens and the answer is given beside it");
  assert.deepEqual(view("Öppna offerterna"), ["/?view=quotes", false]);
  assert.deepEqual(view("kan du öppna underhåll?"), ["/?view=maintenance", false]);
  assert.deepEqual(readOpenRequest("öppna Övre stationen"), { kind: "record", query: "Övre stationen", only: null });
  assert.deepEqual(readOpenRequest("Gå till projektet Nybygget."), { kind: "record", query: "Nybygget", only: "project" });
  for (const text of ["vilka arbetsordrar är öppna?", "öppna den", "visa Björkgatan", "öppna kunden Berg och skapa en offert", "Öppna\nÖvre stationen", "skapa en arbetsorder", "i jobbet står det: öppna kunden Berg", "öppna"]) assert.equal(readOpenRequest(text), null, text);
  // An address in the words is never an address: it is at most a name to look for.
  assert.deepEqual(readOpenRequest("öppna https://evil.example/x"), { kind: "record", query: "https://evil.example/x", only: null });
});

test("one clear record is opened by its own id inside Workflow; several are given to choose among; none is guessed", () => {
  const records: FoundRecord[] = [{ kind: "place", id: "p1", name: "Övre stationen" }, { kind: "machine", id: "m1", name: "Pump Övre stationen" }, { kind: "project", id: "x", name: "Nedre" }];
  assert.deepEqual(chooseRecord("övre stationen", records), { one: records[0] }, "the exact name wins");
  assert.deepEqual(chooseRecord("station", records), { several: [records[0], records[1]] });
  assert.equal(chooseRecord("Mellersta", records), null);
  assert.equal(recordHref(records[0]!), "/?view=maintenance&place=p1");
  for (const kind of ["place", "machine", "project", "customer", "task"] as const) {
    const href = recordHref({ kind, id: "a&b=//evil.example", name: "x", taskKind: "WORK_ORDER" });
    assert.equal(safeLocalPath(href), href, `${kind} stays inside Workflow`);
    assert.doesNotMatch(href, /\/\/evil/);
  }
});

test("the chat opens only what the server answered to this very message, with the app's own question first", () => {
  const route = readFileSync("lib/api-handlers/ai-chat.ts", "utf8");
  assert.match(route, /const opening = form \|\| fromTip \|\| summaryPage \|\| attached \? null : readOpenRequest\(message\.content\);/, "the person's message, never an answer or a record");
  assert.match(route, /runAsAi\(aiPerson, \(\) => answerOpenRequest\(ctx, opening\)\)/, "looked up with the person's rights");
  const panel = readFileSync("features/ai/assistant-panel.tsx", "utf8");
  assert.match(panel, /const path = safeLocalPath\(target\.href\);\s+if \(!path \|\| !\(await confirmLeave\(\)\)\) return;\s+router\.push\(path\);/);
  // No tool opens a page: the model has nothing to call.
  for (const file of ["lib/ai/chat-proposals.ts", "lib/ai/assistant-tools.ts", "lib/agent-runs/tools.ts"]) assert.doesNotMatch(readFileSync(file, "utf8"), /open-request/);
});

test("a run's photo lives in memory only: the state that is saved holds its mark, never the photo", () => {
  const dataUrl = "data:image/jpeg;base64,AAAA";
  const turn = { input: [{ role: "user", content: [{ type: "input_text", text: "Se bilden" }, { type: "input_image", image_url: dataUrl }] }], called: 0, turns: 1, usage: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 } };
  const saved = withoutPhotos(turn);
  assert.doesNotMatch(JSON.stringify(saved), /data:image/);
  assert.equal(missesPhoto(saved), true);
  assert.deepEqual(withPhoto(saved, dataUrl), turn, "put back when the round is taken up again");
  assert.equal(missesPhoto(turn), false);
  assert.ok(JSON.stringify(saved).includes(PHOTO_MARK));
  keepRunPhoto("org1", "m1", dataUrl, 0);
  assert.equal(runPhotoData("org1", "m1", 1), dataUrl);
  assert.equal(runPhotoData("org2", "m1", 1), null, "another company's key finds nothing");
  assert.equal(runPhotoData("org1", "m1", 31 * 60_000), null, "gone after half an hour");
  keepRunPhoto("org1", "m1", dataUrl, 0);
  dropRunPhoto("org1", "m1");
  assert.equal(runPhotoData("org1", "m1", 1), null);
  assert.equal(readRunPhoto(null), null);
  assert.deepEqual(readRunPhoto({ messageId: "m1", tokens: 900, fresh: true, attachmentId: null, dataUrl }), { messageId: "m1", tokens: 900, fresh: true, attachmentId: null, read: false }, "the photo itself never follows into the state");
});

test("the web is searched only when the person has switched it on or asked for it", () => {
  const route = readFileSync("lib/api-handlers/ai-chat.ts", "utf8");
  assert.match(route, /input\.web === true && \(await webSearchStatusFor\(ctx\.organizationId\)\)\.ready/);
  const panel = readFileSync("features/ai/assistant-panel.tsx", "utf8");
  assert.match(panel, /const \[web, setWeb\] = useState\(false\);/);
  assert.match(panel, /const asks = !formPick && asksForWeb\(content\);/);
});
