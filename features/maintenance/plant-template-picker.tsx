"use client";

import { useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { ListSearch, StatusChips } from "@/components/list-filter-bar";
import { Button } from "@/components/ui/button";
import { ChoiceCard } from "@/components/ui/choice-card";
import { plural } from "@/lib/plural";
import {
  isSingleTemplate, PLANT_CATEGORIES, PLANT_CATEGORY_LABELS, PLANT_TEMPLATES, pickPlantTemplates, plantTemplate, rememberPlantTemplate, type PlantCategory, type PlantTemplate,
} from "@/lib/maintenance/plant-templates";

/** Ensamt objekt (ärende #13): no template, and the form asks only for the name and the place. */
export const SINGLE_OBJECT = "single";
/** This person's last templates on this device: a convenience only, the page works the same without it. */
const RECENT_KEY = "workflow.maintenance.templates.recent";

export function readRecentTemplates(): unknown {
  try { return JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "[]"); } catch { return []; }
}
export function rememberRecentTemplate(key: string) {
  try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(rememberPlantTemplate(readRecentTemplates(), key))); } catch { /* storage blocked: nothing to remember */ }
}

const templateLine = (template: PlantTemplate) => `${PLANT_CATEGORY_LABELS[template.category]} · ${isSingleTemplate(template) ? "Ensamt objekt" : plural(template.parts.length, "del", "delar")}`;

/**
 * Mallväljaren på Ny maskin (ärende #13, 2026-12-03: "risk att det blir många så gör en förbättrad urvalfunktion och
 * sökfunktion"): the list's own search (name, trade, other words, parts), the trades as chips with their counts (a drop-down on a
 * phone, StatusChips), Ensamt objekt first as the quick choice, then Senast använda and the rest. The choices are one radio group
 * (ChoiceCard): Tab reaches it once and the arrow keys move in it; Enter in the search takes the first match, Esc empties the search.
 * The list scrolls inside its frame so the fields under it stay near. Pure rules: lib/maintenance/plant-templates.ts.
 */
export function PlantTemplatePicker({ value, onChange, recent }: { value: string; onChange: (value: string) => void; recent: readonly string[] }) {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<PlantCategory | "all">("all");
  const picked = pickPlantTemplates(PLANT_TEMPLATES, { q, category, recent });
  const chosen = plantTemplate(value);
  const shown = [...picked.recent, ...picked.rest];
  const chips = [{ value: "all" as const, label: "Alla", count: picked.counts.all }, ...PLANT_CATEGORIES.map((key) => ({ value: key, label: PLANT_CATEGORY_LABELS[key], count: picked.counts[key] }))];
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Enter never sends the form from the search: it takes the first match.
    if (event.key === "Enter") { event.preventDefault(); if (shown[0]) onChange(shown[0].key); }
    if (event.key === "Escape" && q) { event.preventDefault(); event.stopPropagation(); setQ(""); }
  };
  const card = (template: PlantTemplate) => <ChoiceCard key={template.key} name="mp-template" value={template.key} checked={value === template.key} onChange={onChange}
    title={<span data-testid={`maintenance-template-${template.key}`}>{template.name}</span>} badge={isSingleTemplate(template) ? "Ensamt objekt" : undefined}
    description={<><span className="block">{template.description}</span><span className="block">{templateLine(template)}</span></>} />;
  const heading = (text: string) => <p className="pt-1 text-xs font-medium text-muted-foreground @lg:col-span-2">{text}</p>;
  return <div className="@container grid min-w-0 gap-2" data-testid="maintenance-template-picker">
    <div className="field-label text-xs font-medium" id="mp-template-label">Mall</div>
    <p className="text-xs leading-5 text-muted-foreground">Börja från en anläggning med delar och rondpunkter, ett enskilt objekt, eller välj Ensamt objekt för bara namn och plats.</p>
    <div className="flex flex-wrap items-center gap-2">
      <ListSearch label="Sök mall" placeholder="Sök namn, verksamhet eller del" value={q} onChange={setQ} onKeyDown={onKeyDown} testId="maintenance-template-search" />
    </div>
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <StatusChips label="Verksamhet" chips={chips} value={category} onChange={setCategory} testId="maintenance-template-chips" />
    </div>
    <div role="radiogroup" aria-labelledby="mp-template-label" className="grid max-h-[26rem] gap-2 overflow-y-auto overscroll-contain rounded-xl border bg-muted/30 p-2 @lg:grid-cols-2" data-testid="maintenance-template-list">
      <ChoiceCard name="mp-template" value={SINGLE_OBJECT} checked={value === SINGLE_OBJECT} onChange={onChange}
        title={<span data-testid="maintenance-template-single">Ensamt objekt</span>} description="Bara namn och plats. Resten kan du fylla i senare." />
      {picked.recent.length ? <>{heading("Senast använda")}{picked.recent.map(card)}</> : null}
      {picked.rest.length ? <>{picked.recent.length ? heading(category === "all" ? "Alla mallar" : PLANT_CATEGORY_LABELS[category]) : null}{picked.rest.map(card)}</> : null}
      {!shown.length ? <p className="p-2 text-sm text-muted-foreground @lg:col-span-2" role="status" data-testid="maintenance-template-none">Ingen mall matchar. Ändra sökningen, välj en annan verksamhet eller välj Ensamt objekt.</p> : null}
    </div>
    {value ? <div className="flex flex-wrap items-start gap-2 text-xs leading-5 text-muted-foreground" data-testid="maintenance-template-chosen">
      <p className="min-w-0 flex-1">{chosen
        ? <>Vald: <span className="font-medium text-foreground">{chosen.name}</span>. {chosen.description} {isSingleTemplate(chosen) ? "Inga delar läggs under." : `Delarna ${chosen.parts.join(", ")} läggs under maskinen.`} Gränsvärden och intervall anger ni själva.</>
        : <>Vald: <span className="font-medium text-foreground">Ensamt objekt</span>. Bara namn och plats behövs.</>}</p>
      <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")} data-testid="maintenance-template-clear"><X />Ingen mall</Button>
    </div> : null}
  </div>;
}
