/**
 * Logg och kostnad (2026-12-01): the kind of an SMS read from its delivery key (lib/workflow/notice-channels.ts noticeKey),
 * so nothing more than the key is stored per SMS – no text, no number. Pure.
 */
const PREFIXES: [string, string][] = [
  ["SMS_TEST:", "Test-SMS"],
  ["SMS_CODE:", "Verifieringskod"],
  ["MACHINE_ALARM:", "Maskinlarm"],
  ["ASSIGNED:", "Tilldelad"],
  ["OBSTACLE:", "Hinder"],
  ["ROUND_NOT_DONE:", "Driftrond"],
  ["ROUND_FOLLOW_UP:", "Uppföljning"],
  ["ROUND:", "Driftrond"],
  ["TEAM:", "Teamet"],
  ["COMMENT:", "Kommentar"],
  ["NEWS:", "Nyhet"],
  ["QUOTE:", "Offert"],
  ["ABSENCE_CONFLICT:", "Frånvarokrock"],
];

export function smsLogKind(key: string): string {
  for (const [prefix, label] of PREFIXES) if (key.startsWith(prefix)) return label;
  const stage = key.split("|")[1];
  if (stage === "urgent") return "Akut arbetsorder";
  if (stage === "overdue" || stage === "soon") return "Förfaller";
  if (stage === "action") return "Behöver åtgärdas";
  return "Notis";
}

export const SMS_STATUS_LABEL: Record<string, string> = { queued: "I kö", sent: "Skickat", delivered: "Levererat", failed: "Misslyckades" };
