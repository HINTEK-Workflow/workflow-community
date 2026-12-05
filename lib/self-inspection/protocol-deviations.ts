import { protocolFindings, type RoundFinding } from "@/lib/workflow/round-follow-up";
import type { DeviationSeverity, StoredDeviationType } from "./incidents";

/**
 * Brister från protokoll och ronder i Avvikelser (ärende #20, 2026-12-04: "brister från protokoll och ronder ska också
 * synas i Avvikelser", as the page says). When a protocol is färdigställt, each of its brister (formRowIsFinding – the same rule
 * as Driftronder's "Brister utan arbetsorder" and the round's Från ronden) that has no entry in the log yet becomes one, as if the
 * person who färdigställde had pressed "Till avvikelseloggen" on the row: Öppen, linked to the row's work order when it has one
 * (Pågår, or Åtgärdad when the order is finished – the ordinary rule, ./deviation-link.ts), and Åtgärdad now by that person when
 * the row is ticked Åtgärdad direkt. Akut and Planerad arbetsorder in the round stay as they are. Pure, so Cloud (in the save's
 * transaction), Local and the demo log the same entries; reopening and completing again adds only the new rows.
 */

export type ProtocolDeviationDraft = {
  rowId: string; title: string; description: string;
  /** Åtgärd: the row's comment (Föreslagen åtgärd), or what was done on the spot. */
  action: string;
  severity: DeviationSeverity; category: "IMMEDIATE" | "ROUTINE"; type: StoredDeviationType;
  /** Åtgärdad direkt: the entry starts Åtgärdad, now, by the person who färdigställde. */
  fixedOnSite: boolean;
};

/** The words of an entry that was fixed on the spot without a comment. */
export const FIXED_ON_SITE_ACTION = "Åtgärdad direkt.";

/**
 * The entry's type: Elinstallation for an electrical control (the kfid forms) while the company has an egenkontroll programme,
 * else Övrigt – a neutral type the person can change in the log (a round's brister may be about safety, operation or quality).
 */
export const protocolDeviationType = (input: { formArea?: string | null; hasProgram: boolean }): StoredDeviationType =>
  input.formArea === "kfid" && input.hasProgram ? "SELF_INSPECTION" : "OTHER";

/** One brist as a log entry's text. */
export function protocolDeviationDraft(finding: RoundFinding, type: StoredDeviationType): ProtocolDeviationDraft {
  const firstLine = finding.description.split("\n")[0]?.trim() ?? "";
  const title = (finding.point || firstLine || "Brist").slice(0, 200);
  // The point is the title; the description follows unless it is only the title again.
  const description = finding.description && finding.description !== title ? finding.description.slice(0, 4000) : "";
  const action = (finding.comment || (finding.fixedOnSite && !finding.workOrderId ? FIXED_ON_SITE_ACTION : "")).slice(0, 4000);
  return { rowId: finding.rowId, title, description, action, severity: finding.level, category: finding.level === "HIGH" ? "IMMEDIATE" : "ROUTINE", type, fixedOnSite: finding.fixedOnSite && !finding.workOrderId };
}

/**
 * The entries to add for a protocol that has just been färdigställt: its brister whose row has no entry yet (`logged`: the
 * protocol's row ids that already have one). Nothing for anything but a protocol (kind FORM).
 */
export function protocolDeviationDrafts(protocol: { kind: string; data?: unknown; formArea?: string | null }, input: { hasProgram: boolean; logged: ReadonlySet<string> }): ProtocolDeviationDraft[] {
  if (protocol.kind !== "FORM") return [];
  const type = protocolDeviationType({ formArea: protocol.formArea, hasProgram: input.hasProgram });
  const seen = new Set<string>();
  return protocolFindings(protocol.data).filter((finding) => {
    if (!finding.rowId || input.logged.has(finding.rowId) || seen.has(finding.rowId)) return false;
    seen.add(finding.rowId);
    return true;
  }).map((finding) => protocolDeviationDraft(finding, type));
}
