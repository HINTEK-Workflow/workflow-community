/**
 * Fasta värden i ord (2026-12-23: kortet visade "Kundtyp: COMPANY", "Status: IN_SERVICE", "Nivå: SITE", "Räkna från: FIXED").
 * A field with fixed values is shown with the words Workflow's own pages use, never with the tool's code. The labels are the pages'
 * own tables wherever one exists; a field's table is chosen by the field's name. Pure. tests/tool-labels.test.ts goes through every
 * tool that changes something and fails when a field or a fixed value has no Swedish word here, so a new one cannot be forgotten.
 */
import { CUSTOMER_TYPE_LABELS } from "@/lib/kfid/customer-schema";
import { CATEGORY_LABEL } from "@/lib/integrations/engine/categories";
import { ITEM_STATUS_LABELS, PART_STATUS_LABELS, STORE_LOCATION_KIND_LABELS } from "@/lib/maintenance/model";
import { PLACE_LEVEL_LABELS } from "@/lib/maintenance/place-model";
import { INTERVAL_MODE_LABELS, PLAN_UNIT_LABELS } from "@/lib/maintenance/plan-model";
import { QUOTE_LINE_KIND_LABELS } from "@/lib/quotes/model";
import { DEVIATION_CATEGORIES } from "@/lib/self-inspection/model";
import { PLACE_KIND_LABELS } from "@/lib/workflow/customer-facility";
import { SCHEDULE_FREQUENCY_LABEL } from "@/lib/workflow/form-schedule";
import { MAINTENANCE_CAUSE_LABELS, MAINTENANCE_PRIORITY_LABELS, MAINTENANCE_TYPE_LABELS, OPERATING_STATE_LABELS, WAITING_REASON_LABELS } from "@/lib/workflow/maintenance";
import { OBSTACLE_REASON_LABELS } from "@/lib/workflow/obstacles";
import { PLANNED_ACTIVITY_KIND_LABELS } from "@/lib/workflow/planned-activity";

type Labels = Readonly<Record<string, string>>;

/** A job's statuses as the lists show them, with a booking's and a maintenance item's and a machine's own. */
const STATUS: Labels = {
  PLANNED: "Planerad", IN_PROGRESS: "Pågår", PAUSED: "Pausad", NEEDS_ACTION: "Behöver åtgärdas", COMPLETED: "Färdigställd", CANCELED: "Inställd",
  ...ITEM_STATUS_LABELS, ...PART_STATUS_LABELS,
};

/** The fixed values of each field, by the field's name. A field with several meanings holds them all (no code means two things). */
export const VALUE_LABELS: Readonly<Record<string, Labels>> = {
  category: { ...DEVIATION_CATEGORIES, ...CATEGORY_LABEL },
  cause: MAINTENANCE_CAUSE_LABELS,
  criticality: { A: "A", B: "B", C: "C" },
  customerType: CUSTOMER_TYPE_LABELS,
  frequency: SCHEDULE_FREQUENCY_LABEL,
  intervalMode: INTERVAL_MODE_LABELS,
  kind: { ...PLACE_KIND_LABELS, ...PLANNED_ACTIVITY_KIND_LABELS, ...QUOTE_LINE_KIND_LABELS, ...STORE_LOCATION_KIND_LABELS },
  level: PLACE_LEVEL_LABELS,
  operatingState: OPERATING_STATE_LABELS,
  priority: MAINTENANCE_PRIORITY_LABELS,
  reason: OBSTACLE_REASON_LABELS,
  status: STATUS,
  to: { accept: "Accepterad", decline: "Avböjd", expire: "Utgången" },
  type: MAINTENANCE_TYPE_LABELS,
  unit: PLAN_UNIT_LABELS,
  waitingOn: WAITING_REASON_LABELS,
};

/** A fixed value in Workflow's own words, or null when the field has no fixed values or the value is not one of them. */
export function valueLabel(key: string, value: unknown): string | null {
  return typeof value === "string" ? VALUE_LABELS[key]?.[value] ?? null : null;
}
