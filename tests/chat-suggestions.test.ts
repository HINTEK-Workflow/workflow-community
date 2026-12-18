import assert from "node:assert/strict";
import test from "node:test";
import { CHAT_SUGGESTIONS_SHOWN, suggestionsAt } from "@/lib/ai/chat-suggestions";

test("never more than three suggestions at a time, none twice in one turn, and every one gets its turn", () => {
  for (const length of [4, 5, 6, 7, 11]) {
    const items = Array.from({ length }, (_, index) => `f${index}`);
    const seen = new Set<string>();
    for (let turn = 0; turn < length; turn += 1) {
      const shown = suggestionsAt(items, turn);
      assert.equal(shown.length, CHAT_SUGGESTIONS_SHOWN);
      assert.equal(new Set(shown).size, shown.length);
      for (const item of shown) seen.add(item);
      assert.notDeepEqual(shown, suggestionsAt(items, turn + 1), "the next turn shows others");
    }
    assert.equal(seen.size, length);
  }
});

test("a short list is shown as it is, and no room shows none", () => {
  assert.deepEqual(suggestionsAt(["a", "b"], 5), ["a", "b"]);
  assert.deepEqual(suggestionsAt([], 2), []);
  assert.deepEqual(suggestionsAt(["a", "b", "c", "d"], 1, 0), []);
});
