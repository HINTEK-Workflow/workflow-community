"use client";

import { Badge } from "@/components/ui/badge";
import { ListPreviewPane, PreviewRows } from "@/components/list-preview-pane";
import type { ListSplitPane } from "@/components/list-split";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { plural } from "@/lib/plural";
import { basisStatusText } from "@/lib/payroll/basis";
import { PAYROLL_MODE_LABELS, PAYROLL_SYSTEM_LABELS } from "@/lib/payroll/codes";
import { ABSENCE_EXPORT_FIELDS, DELIMITER_LABELS, ENCODING_LABELS, EXPORT_FORMAT_LABELS, EXPORT_KIND_LABELS, ROWS_PER_LABELS, WORKED_EXPORT_FIELDS, type ExportTemplate } from "@/lib/payroll/export";
import { payrollOpened } from "@/lib/workflow/time-tabs";
import { hoursText, RUN_KIND, RUN_STATUS, runCounts, when, type BasisAnswer, type PayrollOverview } from "./payroll-panel";

/**
 * Förhandsvisning i Lön och export (2026-12-21; components/list-split.tsx): a person in Löneunderlag, an export template and a
 * run in Historik beside their list. The pane reads nothing of its own: it draws what the list was given (`basis`, `overview`), which
 * the server refused anyone without the right to it (lib/payroll/server.ts requireExport, payrollOverview), so it can never show an
 * hour or an absence its list does not hold. Changes are made with the rows' own buttons and in Tid › Teamet.
 */
export function PayrollPreview({ open, basis, overview }: { open: ListSplitPane; basis: BasisAnswer | null; overview: PayrollOverview | null }) {
  const opened = payrollOpened(open.href);
  const shared = { focusKey: open.focusKey, onClose: open.onClose, testId: "payroll-pane" } as const;
  if (opened?.kind === "person") {
    const person = basis?.people.find((item) => item.userId === opened.id) ?? null;
    if (!person) return <ListPreviewPane kind="Löneunderlag" title="Löneunderlag" {...shared}>
      <p className="text-sm text-muted-foreground">{basis ? "Personen har ingen tid eller godkänd frånvaro i perioden." : "Välj Visa underlaget, så står personens tid och frånvaro här."}</p>
    </ListPreviewPane>;
    return <ListPreviewPane kind="Löneunderlag" title={person.name} {...shared}
      badges={<Badge variant="outline" className={indicatorBadge("neutral")}>{basisStatusText(person)}</Badge>}
      facts={[
        { label: "Anställningsnummer", value: person.employeeNumber || "Saknas" },
        { label: "Period", value: basis!.period },
        { label: "Arbetad tid", value: hoursText(person.workedMinutes) },
        { label: "Frånvaro", value: hoursText(person.absenceMinutes) },
      ]}>
      <PreviewRows title="Arbetad tid per tidstyp" testId="payroll-pane-worked" rows={person.worked.map((item) => ({ id: `${item.timeType}|${item.code}`, name: item.timeType, note: item.code ? `Kod ${item.code}` : "Ingen kod", value: hoursText(item.minutes) }))} />
      <PreviewRows title="Frånvaro" testId="payroll-pane-absence" rows={person.absence.map((item) => ({ id: item.type, name: item.label, note: [item.code ? `Kod ${item.code}` : "Ingen kod", plural(item.days, "dag", "dagar")].join(" · "), value: hoursText(item.minutes) }))} />
    </ListPreviewPane>;
  }
  const loading = overview ? undefined : "Hämtar…";
  if (opened?.kind === "template") {
    const template = overview ? [...overview.settings.exportTemplates, ...overview.presets].find((item) => item.id === opened.id) : undefined;
    if (!template) return <ListPreviewPane kind="Exportmall" title="Exportmall" {...shared} loading={loading} error={overview ? "Mallen finns inte längre." : undefined} />;
    return <TemplatePreview template={template} shared={shared} />;
  }
  const run = overview?.runs.find((item) => item.id === opened?.id);
  if (!run) return <ListPreviewPane kind="Historik" title="Historik" {...shared} loading={loading} error={overview ? "Händelsen finns inte bland de tjugo senaste längre." : undefined} />;
  const status = RUN_STATUS[run.status];
  return <ListPreviewPane kind={run.direction === "import" ? "Import" : "Export"} title={RUN_KIND[run.kind] ?? run.kind} {...shared}
    badges={<Badge variant="outline" className={indicatorBadge(status?.tone ?? "warning")}>{status?.label ?? run.status}</Badge>}
    facts={[
      { label: "När", value: when(run.createdAt) },
      { label: "Fil", value: run.fileName || "–" },
      { label: "System", value: (PAYROLL_SYSTEM_LABELS as Record<string, string>)[run.system] ?? (run.system || "–") },
      { label: "Sätt", value: (PAYROLL_MODE_LABELS as Record<string, string>)[run.mode] ?? run.mode },
      ...runCounts(run).map((item) => ({ label: item.label, value: String(item.value) })),
    ]}>
    <PreviewRows title="Rader med fel" testId="payroll-pane-errors" rows={run.errors.map((item, index) => ({ id: String(index), name: item.message ?? "", note: item.row ? `Rad ${item.row}` : undefined }))} />
  </ListPreviewPane>;
}

function TemplatePreview({ template, shared }: { template: ExportTemplate; shared: { focusKey: number; onClose: () => void; testId: string } }) {
  const fields: Record<string, string> = template.kind === "absence" ? ABSENCE_EXPORT_FIELDS : WORKED_EXPORT_FIELDS;
  const own = !template.id.startsWith("preset-");
  // PAXml has its own shape: the columns and the text settings only shape the preview of the file (lib/payroll/export.ts).
  const paxml = template.format === "paxml", csv = template.format === "csv";
  return <ListPreviewPane kind="Exportmall" title={template.name} {...shared}
    badges={<Badge variant="outline" className={indicatorBadge(own ? "info" : "neutral")}>{own ? "Egen mall" : "Workflows mall"}</Badge>}
    facts={[
      { label: "Innehåll", value: paxml ? "Tid och frånvaro" : EXPORT_KIND_LABELS[template.kind] },
      { label: "Format", value: EXPORT_FORMAT_LABELS[template.format] },
      paxml ? null : { label: "En rad per", value: ROWS_PER_LABELS[template.rowsPer] },
      csv ? { label: "Avgränsare", value: DELIMITER_LABELS[template.delimiter] } : null,
      csv ? { label: "Teckenkodning", value: ENCODING_LABELS[template.encoding] } : null,
      csv ? { label: "Filändelse", value: template.extension } : null,
      paxml ? null : { label: "Datumformat", value: template.dateFormat },
      paxml ? null : { label: "Decimaltecken", value: template.decimal === "," ? "Komma" : "Punkt" },
      paxml ? null : { label: "Rubrikrad först", value: template.header ? "Ja" : "Nej" },
      !paxml && template.kind === "absence" ? { label: "Ansökt frånvaro", value: template.statuses.includes("APPLIED") ? "Tas med" : "Tas inte med" } : null,
    ]}>
    {paxml ? null : <PreviewRows title="Kolumner i ordning" testId="payroll-pane-columns" rows={template.columns.map((column, index) => ({ id: `${index}`, name: fields[column.field] ?? column.field,
      note: column.field === "fixed" ? column.value || undefined : column.header && column.header !== fields[column.field] ? `Rubrik i filen: ${column.header}` : undefined, value: String(index + 1) }))} />}
  </ListPreviewPane>;
}
