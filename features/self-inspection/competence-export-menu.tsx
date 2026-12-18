"use client";

import { FileSpreadsheet } from "lucide-react";
import { ExportMenu } from "@/features/workflow/export-menu";
import { saveBlob } from "@/lib/download";
import { swedishDayKey } from "@/lib/swedish-time";
import { competenceCsv } from "@/lib/self-inspection/competence-export";
import type { SelfInspectionView } from "@/lib/self-inspection/model";

/**
 * Exportera on Kompetenskort (2026-12-16: the shared Exportera window everywhere): the people with something on their card
 * as "Ta med", all ticked, and the CSV for Excel. The same window on the computer's page, the register and the phone's rows.
 */
export function CompetenceExport({ view, variant, disabled }: { view: Pick<SelfInspectionView, "credentials" | "competenceCards">; variant?: "outline" | "ghost"; disabled?: boolean }) {
  const cards = view.competenceCards ?? [];
  const people = new Map<string, string>();
  for (const card of cards) people.set(card.personId, card.name || "Okänd person");
  for (const item of view.credentials) if (!people.has(item.personId)) people.set(item.personId, item.name || "Okänd person");
  const choices = [...people].map(([id, title]) => ({ id, title })).sort((a, b) => a.title.localeCompare(b.title, "sv"));
  const run = ({ selected }: { selected: string[] }) => {
    const wanted = new Set(selected);
    saveBlob(competenceCsv(view.credentials.filter((item) => wanted.has(item.personId)), cards.filter((card) => wanted.has(card.personId))),
      `kompetenskort-${swedishDayKey(new Date())}.csv`, "text/csv;charset=utf-8");
  };
  return <ExportMenu testId="competence-export" title="Exportera kompetenskort" variant={variant} disabled={disabled || !choices.length}
    description="Utbildningar, intyg och kortens uppgifter, en rad per post. Filen öppnas i Excel."
    choices={choices} formats={[{ id: "competence-csv", label: "CSV (Excel)", icon: FileSpreadsheet, primary: true, run }]} />;
}
