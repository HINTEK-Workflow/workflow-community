import assert from "node:assert/strict";
import test from "node:test";
import { Ban, Check, Plus, Save, Trash2, X } from "lucide-react";
import { actionIconOf } from "../components/action-icon";

test("a dialog's button gets the icon its first words say, never an arrow (2026-12-22)", () => {
  assert.equal(actionIconOf("Avbryt"), X);
  assert.equal(actionIconOf("Spara urvalet"), Save);
  assert.equal(actionIconOf("Ta bort"), Trash2);
  assert.equal(actionIconOf("Skapa"), Plus);
  assert.equal(actionIconOf("Stäng av modulen"), Ban);
  assert.equal(actionIconOf("Visa innehållet"), Check);
});
