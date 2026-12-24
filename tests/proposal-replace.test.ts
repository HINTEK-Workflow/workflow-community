import assert from "node:assert/strict";
import test from "node:test";
import { asksForAnother, asksForChange, coversProposal, replacedProposals, type WaitingProposal } from "../lib/ai/proposal-replace";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 23, 10, minute));
const order = (id: string, title: string, minute = 0, more: Record<string, unknown> = {}): WaitingProposal => ({ id, payload: { title, ...more }, resourceId: "chat", createdAt: at(minute) });
const pick = (title: string, waiting: WaitingProposal[], texts: string[], since: Date | null = null, more: Record<string, unknown> = {}) => replacedProposals({ kind: "WORK_ORDER", payload: { title, ...more }, waiting, texts, since });

test("the person's words: a correction, one more, or neither", () => {
  for (const text of ["ändra den till måndag", "nej, på måndag i stället", "det skulle vara 6–8, jag skrev fel", "Rätta rubriken", "byt datum till fredag", "ändra den också till måndag"]) {
    assert.equal(asksForChange(text), true, text);
    assert.equal(asksForAnother(text), false, text);
  }
  for (const text of ["skapa en till för ventilen", "en för ventilen också", "och en för ventilen", "samma för Brf Eken", "och 12–16", "och skapa en arbetsorder för ventilen"]) assert.equal(asksForAnother(text), true, text);
  for (const text of ["byt filter på pumpen", "var 6:e månad", "den 30 december", "ja"]) assert.deepEqual([asksForChange(text), asksForAnother(text)], [false, false], text);
});

test("another work order waits beside the first; a correction takes its place", () => {
  const pump = order("pump", "Byt filter på pumpen");
  assert.deepEqual(pick("Kontrollera ventilen", [pump], ["Skapa en arbetsorder: kontrollera ventilen"]), []);
  assert.deepEqual(pick("Kontrollera ventilen", [pump], ["och en för ventilen", "Skapa en arbetsorder för pumpen"], at(0)), []);
  assert.deepEqual(pick("Byt filter på pumpen", [pump], ["ändra den till måndag"], null, { dueDate: "2026-12-28" }), ["pump"]);
  assert.deepEqual(pick("Byt filter och olja på pumpen", [pump], ["på måndag, och oljan med", "Skapa en arbetsorder: byt filter på pumpen"], at(0)), ["pump"]);
});

test("of several that wait only the one that is meant is replaced", () => {
  const waiting = [order("pump", "Byt filter på pumpen", 1), order("ventil", "Kontrollera ventilen", 2)];
  assert.deepEqual(pick("Byt stort filter på pumpen", waiting, ["ändra den till stort filter"]), ["pump"]);
  assert.deepEqual(pick("Något helt annat", waiting, ["ändra rubriken"]), ["ventil"], "nothing alike: the newest");
});

test("an answer that goes on with a new assignment never takes the place of what was proposed before it", () => {
  const before = order("a", "Byt filter på pumpen", 1);
  assert.deepEqual(pick("Kontrollera ventilen", [before], ["kontrollera ventilen", "Skapa en arbetsorder"], at(5)), []);
});

test("the same name for another customer is another thing", () => {
  const eken = order("eken", "Årlig service", 1, { customerId: "k1" });
  assert.deepEqual(pick("Årlig service", [eken], ["samma för Brf Eken"], at(0), { customerId: "k2" }), []);
  assert.deepEqual(pick("Årlig service", [eken], ["Skapa en arbetsorder Årlig service"], null, { customerId: "k1" }), ["eken"], "the same thing again");
});

test("cards: replaced when the new one holds all the old one held; the step references are no records", () => {
  const card = (...names: string[]) => ({ title: "Kort", steps: names.map((name) => ({ tool: "create_maintenance_part", input: { name, placeId: "@1" } })) });
  assert.equal(coversProposal("CARD", card("Fläkt", "Filter"), card("Fläkt")), true);
  assert.equal(coversProposal("CARD", card("Fläkt"), card("Fläkt", "Filter")), false);
  assert.equal(coversProposal("CARD", { steps: [] }, { steps: [] }), false);
});

test("time: another part of the day waits beside the first, overlapping time takes its place", () => {
  const time = (from: number, to: number) => ({ taskId: "t", startedAt: `2026-12-23T${String(from).padStart(2, "0")}:00:00.000Z`, endedAt: `2026-12-23T${to}:00:00.000Z` });
  const waiting = [{ id: "fm", payload: time(6, 10), resourceId: "t", createdAt: at(0) }];
  const pickTime = (payload: unknown, texts: string[], since: Date | null = null) => replacedProposals({ kind: "TIME_ENTRY", payload, waiting, texts, since });
  assert.deepEqual(pickTime(time(11, 15), ["och 12–16", "Skriv tid 7–11"], at(0)), []);
  assert.deepEqual(pickTime(time(11, 15), ["Skriv tid 12–16 på samma arbetsorder"]), []);
  assert.deepEqual(pickTime(time(7, 11), ["8–12"], at(0)), ["fm"]);
  assert.deepEqual(pickTime(time(11, 15), ["det skulle vara 12–16"]), ["fm"]);
});
