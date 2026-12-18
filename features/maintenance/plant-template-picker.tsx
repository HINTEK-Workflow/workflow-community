"use client";

import { useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { LayoutTemplate, X } from "lucide-react";
import { ListFilterBar } from "@/components/list-filter-bar";
import { Button } from "@/components/ui/button";
import { ChoiceCard } from "@/components/ui/choice-card";
import { Modal, ShowMore } from "@/features/kfid/ui";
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
 * The library opens in a box of its own (2026-12-14): the card Mall only says what is chosen, so Uppgifter and Position stand
 * near the top of the page and stay where they are. A press on a choice takes it and closes the box; with the keyboard the arrows move
 * the choice and Enter closes. Without a search or a trade the list shows the first few, and Visa fler the rest. Pure rules:
 * lib/maintenance/plant-templates.ts.
 */
/** How many choices the list shows before Visa fler. */
export const TEMPLATES_SHOWN = 8;
export function PlantTemplatePicker({ value, onChange, recent }: { value: string; onChange: (value: string) => void; recent: readonly string[] }) {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<PlantCategory | "all">("all");
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const picked = pickPlantTemplates(PLANT_TEMPLATES, { q, category, recent });
  const chosen = plantTemplate(value);
  const shown = [...picked.recent, ...picked.rest];
  const chips = [{ value: "all" as const, label: "Alla", count: picked.counts.all }, ...PLANT_CATEGORIES.map((key) => ({ value: key, label: PLANT_CATEGORY_LABELS[key], count: picked.counts[key] }))];
  const choose = (key: string) => {
    onChange(key);
    // The box lies outside the form, so the form is told here that something is changed (its question before leaving).
    field.current?.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const take = (key: string) => { choose(key); setOpen(false); };
  // Esc in a search with words empties it first, as on the lists; the next one closes the box.
  const onOpenChange = (next: boolean) => { if (!next && q && document.activeElement?.getAttribute("type") === "search") setQ(""); else setOpen(next); };
  // A press on a card takes it, also the one already chosen; the arrow keys' own clicks have no press behind them.
  const onPress = (event: MouseEvent<HTMLDivElement>) => {
    const radio = event.detail > 0 && event.target instanceof Element ? event.target.closest("label")?.querySelector<HTMLInputElement>('input[type="radio"]') : null;
    if (radio) { event.preventDefault(); take(radio.value); }
  };
  const onListKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement && event.target.type === "radio") { event.preventDefault(); take(event.target.value); }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Enter never sends the form from the search: it takes the first match.
    if (event.key === "Enter") { event.preventDefault(); if (shown[0]) take(shown[0].key); }
    if (event.key === "Escape" && q) { event.preventDefault(); event.stopPropagation(); setQ(""); }
  };
  const card = (template: PlantTemplate) => <ChoiceCard key={template.key} name="mp-template" value={template.key} checked={value === template.key} onChange={choose}
    title={<span data-testid={`maintenance-template-${template.key}`}>{template.name}</span>} badge={isSingleTemplate(template) ? "Ensamt objekt" : undefined}
    description={<><span className="block">{template.description}</span><span className="block">{templateLine(template)}</span></>} />;
  const heading = (text: string) => <p className="pt-1 text-xs font-medium text-muted-foreground @lg:col-span-2 @4xl:col-span-3">{text}</p>;
  // A search or a trade shows every match; the whole catalogue the first few, so the fields under it stay near.
  const narrowed = Boolean(q.trim()) || category !== "all";
  const limit = narrowed || all ? Infinity : TEMPLATES_SHOWN;
  const recentShown = picked.recent.slice(0, limit);
  const restShown = picked.rest.slice(0, Math.max(0, limit - recentShown.length));
  return <div ref={field} className="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-3" data-testid="maintenance-template-field">
    {/* Room for three lines from the start, so a choice does not move the fields under it. */}
    <div className="min-h-[3.75rem] min-w-[min(100%,16rem)] flex-1 text-sm" aria-live="polite" data-testid="maintenance-template-chosen">
      {!value ? <><p className="font-medium">Ingen mall vald</p><p className="text-xs leading-5 text-muted-foreground">Du kan välja en mall eller fylla i allt själv.</p></>
        : chosen ? <><p className="font-medium">{chosen.name}</p><p className="text-xs leading-5 text-muted-foreground">{chosen.description} {isSingleTemplate(chosen) ? "Inga delar läggs under." : `Delarna ${chosen.parts.join(", ")} läggs under maskinen.`} Gränsvärden och intervall anger ni själva.</p></>
        : <><p className="font-medium">Ensamt objekt</p><p className="text-xs leading-5 text-muted-foreground">Bara namn och plats behövs.</p></>}
    </div>
    <div className="flex shrink-0 flex-wrap items-center gap-2">
      <Button type="button" variant="outline" onClick={() => setOpen(true)} data-testid="maintenance-template-open"><LayoutTemplate />{value ? "Byt mall" : "Välj mall"}</Button>
      {value ? <Button type="button" variant="ghost" onClick={() => choose("")} data-testid="maintenance-template-clear"><X />Ingen mall</Button> : null}
    </div>
    <Modal open={open} onOpenChange={onOpenChange} title="Välj mall" size="form" autosaves>
    <div className="@container grid min-w-0 gap-3" data-testid="maintenance-template-picker">
    <span className="sr-only" id="mp-template-label">Mall</span>
    {/* The lists' own top (2026-12-08: "Använd listvyn som är på de sidor med listor"): the trades as the status chips on the
        first row with their counts and Alla last, the search on the row under – the same bar, places and widths as Arbetsordrar. */}
    <ListFilterBar testId="maintenance-template" inForm label="Sök och filtrera mallar"
      chips={{ label: "Verksamhet", chips, value: category, onChange: setCategory, testId: "maintenance-template-chips" }}
      search={{ label: "Sök mall", placeholder: "Sök namn, verksamhet eller del", value: q, onChange: setQ, onKeyDown, testId: "maintenance-template-search" }} />
    <div role="radiogroup" aria-labelledby="mp-template-label" className="grid gap-2 @lg:grid-cols-2 @4xl:grid-cols-3" data-testid="maintenance-template-list" onClick={onPress} onKeyDown={onListKey}>
      <ChoiceCard name="mp-template" value={SINGLE_OBJECT} checked={value === SINGLE_OBJECT} onChange={choose}
        title={<span data-testid="maintenance-template-single">Ensamt objekt</span>} description="Bara namn och plats. Resten kan du fylla i senare." />
      {recentShown.length ? <>{heading("Senast använda")}{recentShown.map(card)}</> : null}
      {restShown.length ? <>{recentShown.length ? heading(category === "all" ? "Alla mallar" : PLANT_CATEGORY_LABELS[category]) : null}{restShown.map(card)}</> : null}
      {!shown.length ? <p className="p-2 text-sm text-muted-foreground @lg:col-span-2 @4xl:col-span-3" role="status" data-testid="maintenance-template-none">Ingen mall matchar. Ändra sökningen, välj en annan verksamhet eller välj Ensamt objekt.</p> : null}
    </div>
    <ShowMore className="mt-0" shown={recentShown.length + restShown.length} total={shown.length} onMore={() => setAll(true)} testId="maintenance-template-more" />
    </div>
    </Modal>
  </div>;
}
