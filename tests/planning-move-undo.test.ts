import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Planeringskalendern (2026-11-20): "Flytten är ångrad." stayed under the calendar through later saves. Spara-regeln (2026-12-02):
// dra och släpp sparar direkt och ger en toast med Ångra, as create and remove do – the row under the calendar is gone; Ångra says
// "Flytten är ångrad." in the short toast every other saved event uses (lib/workflow/toast.ts notice, 3.5 s).

const source = readFileSync("features/kfid/workflow-projects.tsx", "utf8");

test("a move is a toast with Ångra, and Ångra says it in a short toast", () => {
  const move = source.slice(source.indexOf("async function moveActivity"), source.indexOf("// New planning only targets projects"));
  assert.match(move, /const undo = \[\{ label: "Ångra", run: \(\) => \{ void onSave\(\{ id: activity\.id, version: result\.version/);
  assert.match(move, /\.then\(\(\) => notice\("Flytten är ångrad\."\)\)/);
  assert.match(move, /announceWarning\(`\$\{activity\.title\} flyttades till \$\{dayText\}\. Tidskrock: /, "a clash is the warning toast, with Ångra");
  assert.match(move, /else announce\(`\$\{activity\.title\} flyttades till \$\{dayText\}\.`, false, undo\);/);
  assert.doesNotMatch(source, /setMoveNotice|planning-move-notice/, "no row of its own under the calendar");
  assert.match(source, /import \{ announce, announceWarning, notice \} from "@\/lib\/workflow\/toast";/);
});
