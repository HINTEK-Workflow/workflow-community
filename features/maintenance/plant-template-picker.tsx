"use client";

import { useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { ListFilterBar } from "@/components/list-filter-bar";
import { Button } from "@/components/ui/button";
import { ChoiceCard } from "@/components/ui/choice-card";
import { ShowMore } from "@/features/kfid/ui";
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
 * sökfunktion"): the lists' own top (ListFilterBar, 2026-12-08) – the trades as chips with their counts and Alla last (a drop-down
 * under 640 px), the search (name, trade, other words, parts) on the row under – Ensamt objekt first as the quick choice, then Senast använda and the rest. The choices are one radio group
 * (ChoiceCard): Tab reaches it once and the arrow keys move in it; Enter in the search takes the first match, Esc empties the search.
 * Ny maskin's standard look (2026-12-07: "väldigt konstigt utseende"): the picker stands in its own card (Mall) as a plain
 * grid, no scrolling grey well; without a search or a trade it shows the first few, and Visa fler shows the rest. Pure rules:
 * lib/maintenance/plant-templates.ts.
 */
/** How many choices the grid shows before Visa fler (with Ensamt objekt: three rows of three). */
export const TEMPLATES_SHOWN = 8;
export function PlantTemplatePicker({ value, onChange, recent }: { value: string; onChange: (value: string) => void; recent: readonly string[] }) {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<PlantCategory | "all">("all");
  const [all, setAll] = useState(false);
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
  const heading = (text: string) => <p className="pt-1 text-xs font-medium text-muted-foreground @lg:col-span-2 @4xl:col-span-3">{text}</p>;
  // A search or a trade shows every match; the whole catalogue the first few, so the fields under it stay near.
  const narrowed = Boolean(q.trim()) || category !== "all";
  const limit = narrowed || all ? Infinity : TEMPLATES_SHOWN;
  const recentShown = picked.recent.slice(0, limit);
  const restShown = picked.rest.slice(0, Math.max(0, limit - recentShown.length));
  return <div className="@container grid min-w-0 gap-3" data-testid="maintenance-template-picker">
    <span className="sr-only" id="mp-template-label">Mall</span>
    {/* The lists' own top (2026-12-08: "Använd listvyn som är på de sidor med listor"): the trades as the status chips on the
        first row with their counts and Alla last, the search on the row under – the same bar, places and widths as Arbetsordrar. */}
    <ListFilterBar testId="maintenance-template" inForm label="Sök och filtrera mallar"
      chips={{ label: "Verksamhet", chips, value: category, onChange: setCategory, testId: "maintenance-template-chips" }}
      search={{ label: "Sök mall", placeholder: "Sök namn, verksamhet eller del", value: q, onChange: setQ, onKeyDown, testId: "maintenance-template-search" }} />
    <div role="radiogroup" aria-labelledby="mp-template-label" className="grid gap-2 @lg:grid-cols-2 @4xl:grid-cols-3" data-testid="maintenance-template-list">
      <ChoiceCard name="mp-template" value={SINGLE_OBJECT} checked={value === SINGLE_OBJECT} onChange={onChange}
        title={<span data-testid="maintenance-template-single">Ensamt objekt</span>} description="Bara namn och plats. Resten kan du fylla i senare." />
      {recentShown.length ? <>{heading("Senast använda")}{recentShown.map(card)}</> : null}
      {restShown.length ? <>{recentShown.length ? heading(category === "all" ? "Alla mallar" : PLANT_CATEGORY_LABELS[category]) : null}{restShown.map(card)}</> : null}
      {!shown.length ? <p className="p-2 text-sm text-muted-foreground @lg:col-span-2 @4xl:col-span-3" role="status" data-testid="maintenance-template-none">Ingen mall matchar. Ändra sökningen, välj en annan verksamhet eller välj Ensamt objekt.</p> : null}
    </div>
    <ShowMore className="mt-0" shown={recentShown.length + restShown.length} total={shown.length} onMore={() => setAll(true)} testId="maintenance-template-more" />
    {value ? <div className="flex flex-wrap items-start gap-2 text-xs leading-5 text-muted-foreground" data-testid="maintenance-template-chosen">
      <p className="min-w-0 flex-1">{chosen
        ? <>Vald: <span className="font-medium text-foreground">{chosen.name}</span>. {chosen.description} {isSingleTemplate(chosen) ? "Inga delar läggs under." : `Delarna ${chosen.parts.join(", ")} läggs under maskinen.`} Gränsvärden och intervall anger ni själva.</>
        : <>Vald: <span className="font-medium text-foreground">Ensamt objekt</span>. Bara namn och plats behövs.</>}</p>
      <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")} data-testid="maintenance-template-clear"><X />Ingen mall</Button>
    </div> : null}
  </div>;
}
