/**
 * Förslag på nästa fråga (#62 etapp 3d, 2026-12-09): Workflow AI may end an answer with a line "Förslag: a | b | c". The line is not
 * shown as text; the chat shows the questions as chips under the last answer, asked with one tap. Up to three, each 3–90 characters.
 * Pure, so the chat, Kopiera and the tests read the same rule.
 */
export function splitFollowUps(text: string): { body: string; followUps: string[] } {
  const lines = text.replace(/\s+$/, "").split(/\r?\n/);
  const last = /^\s*\**Förslag\**:\**\s*(.+)$/i.exec(lines[lines.length - 1] ?? "");
  if (!last) return { body: text, followUps: [] };
  const followUps = last[1]!.split("|").map((item) => item.replace(/\*\*/g, "").trim()).filter((item) => item.length >= 3 && item.length <= 90).slice(0, 3);
  return { body: lines.slice(0, -1).join("\n").replace(/\s+$/, ""), followUps };
}
