import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { confirmLeave, leaveWithoutAsking, leavingWithoutAsking, registerLeaveGuard } from "@/lib/workflow/leave-guard";

// Spara-regeln (2026-12-02): with several changed cards on one page a way out asks ONE question; the editors that save themselves
// save first, before any question.

/** A guard that asks like useUnsavedGuard does: when the answer is Kasta it lets the rest of the way out go without a question. */
const asking = (answer: boolean, asked: string[], name: string) => async () => {
  if (leavingWithoutAsking()) return true;
  asked.push(name);
  if (answer) leaveWithoutAsking();
  return answer;
};

test("two changed cards: the first asks, Kasta lets the second go without a question", async () => {
  const asked: string[] = [];
  const off = [registerLeaveGuard(asking(true, asked, "first")), registerLeaveGuard(asking(true, asked, "second"))];
  assert.equal(await confirmLeave(), true);
  assert.deepEqual(asked, ["first"], "one question");
  off.forEach((remove) => remove());
});

test("Fortsätt redigera stops the way out at once", async () => {
  const asked: string[] = [];
  const off = [registerLeaveGuard(asking(false, asked, "first")), registerLeaveGuard(asking(true, asked, "second"))];
  assert.equal(await confirmLeave(), false);
  assert.deepEqual(asked, ["first"]);
  off.forEach((remove) => remove());
});

test("an editor that saves itself saves before the question, also when it was registered last", async () => {
  const order: string[] = [];
  const off = [
    registerLeaveGuard(asking(true, order, "form")),
    registerLeaveGuard(async () => { order.push("autosave"); return true; }, { saves: true }),
  ];
  assert.equal(await confirmLeave(), true);
  assert.deepEqual(order, ["autosave", "form"]);
  off.forEach((remove) => remove());
});

test("a link asks once for the page: the first guard takes the click and asks through confirmLeave", () => {
  const source = readFileSync("lib/workflow/use-unsaved-guard.ts", "utf8");
  assert.match(source, /if \(claimedClicks\.has\(event\)\) return;/);
  assert.match(source, /void confirmLeave\(\)\.then/);
  assert.match(source, /registerLeaveGuard\(mayLeave, \{ saves: canFlush \}\)/);
});
