import { createElement } from "react";
import { Ban, Check, Copy, Download, Mail, Pencil, Play, Plus, RotateCcw, Save, Send, Trash2, Upload, X, type LucideIcon } from "lucide-react";

/**
 * The icon of a dialog's or a question's button from its words (2026-12-22, "Lägg till ikoner så det blir lika överallt i
 * workflow"): a button that has no icon of its own gets the one its first word says, so Avbryt, Spara and Ta bort look the same in
 * every window. No arrows (Driftrondens popup, 2026-10-24: "gillar inte pil"); a button whose words say nothing known gets
 * the tick of a done choice.
 */
const RULES: readonly [RegExp, LucideIcon][] = [
  [/^stäng av/i, Ban],
  [/^(avbryt|stäng|kasta|släng)/i, X],
  [/^(ta bort|radera|töm)/i, Trash2],
  [/^(spara|uppdatera)/i, Save],
  [/^(skapa|lägg till|ny |nytt |lägg in)/i, Plus],
  [/^(kopiera|duplicera)/i, Copy],
  [/^(skicka|bjud in|dela)/i, Send],
  [/^(mejla|e-posta)/i, Mail],
  [/^(ladda ner|hämta|exportera)/i, Download],
  [/^(ladda upp|läs in|importera)/i, Upload],
  [/^(redigera|ändra|byt namn)/i, Pencil],
  [/^(starta|börja|kör)/i, Play],
  [/^(återställ|ångra|återkalla)/i, RotateCcw],
  [/^(spärra|stoppa|pausa|stäng av|avsluta)/i, Ban],
];

export function actionIconOf(label: string): LucideIcon {
  const text = label.trim();
  return RULES.find(([rule]) => rule.test(text))?.[1] ?? Check;
}

/** The icon element before a button's words (hidden from assistive technology: the words name the button). */
export function ActionIcon({ label }: { label: string }) {
  return createElement(actionIconOf(label), { "aria-hidden": true });
}
