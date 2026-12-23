"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, ListChecks, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ListSearch } from "@/components/list-search";
import { PageBackButton, SectionTabsPlacement, useSubPageTrail } from "@/components/page-shell";
import { SubMenu, SubMenuRailLink } from "@/components/sub-menu";
import { SettingsOpenPart, settingsTabs } from "@/features/workflow/section-tabs";
import { settingsFactsScope, useSettingsFacts } from "@/features/workflow/settings-facts";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { settingsTabDefs, type SettingsTabOptions } from "@/lib/workflow/settings-tabs";
import {
  SETTINGS_SCOPE_LABEL, markedItem, searchSettings, settingsAreaHref, settingsAreaStatus, settingsAreas, settingsPartHref, settingsPartStatus, settingsPlaceNow,
  settingsTaskHref, settingsTaskNow, settingsTasks, type SettingsArea, type SettingsFacts, type SettingsPartStatus, type SettingsTask,
} from "@/lib/workflow/settings-structure";

/**
 * Inställningar som lista med sök (beslut 2026-12-11; docs/ui-system.md, "Inställningar som lista"): the areas in a list to the
 * left – Mina and Företagets, each with one line on how it stands and, under the open area, its parts – and ONE part of the
 * area's page to the right, the page's own cards unchanged. The search over the list finds single settings and opens the part
 * with the setting marked; a few guided tasks at the top walk through the real parts in order. Replaces the tab row of
 * Inställningar; the structure is lib/workflow/settings-structure.ts and the two panes `SplitPane` (variant `panes`), the same
 * base as Kopplingar's list, whose areas are parts of this list now.
 *
 * Every choice is an address (?view=<area>&section=<part>, &mark=<setting>, &guide=<task>&gstep=<n>), so Bakåt, links and the
 * search commands work as before, and every link keeps the page where it is (`scroll={false}`): on a wide screen the panes scroll
 * inside themselves and the window has nothing to scroll. Narrower, the list is the first screen and a part the second, with
 * Tillbaka. `single={false}` draws a page of its own under an area whole, beside the list: a person, an invitation and
 * Operatörskonton (2026-12-13: "Listan försvinner när jag går till ett underobjekt" – the list stays on every page under it).
 *
 * The list is the app's sub-menu (components/sub-menu.tsx, the same component as the tree of Underhåll): a column beside the
 * menu from the top bar to the foot of the window, its heading row and search box standing still and the rows under them
 * scrolling with the menu's thin line; folded in sideways it is a rail with one icon per area. Folding never moves the page.
 *
 * The pane is marked `data-settings-pane`: a form or a few switches is at most 48 rem wide (app/globals.css; förslag 8,
 * "Maxbredd, en kolumn", 2026-12-19 and 2026-12-21); a part marked `wide` – a table, a register, a log – takes the whole pane.
 */
/** Parts with an address of their own: the breadcrumbs of the page already end with their name (lib/workflow/navigation.ts). */
const OWN_CRUMB: readonly string[] = ["company_values", "risk_questions", "operator_accounts"];

export function SettingsShell({ view, options, facts, scope, single = true, notices = null, children }: {
  view: string; options: SettingsTabOptions;
  /** What the page itself already knows (theme, the company's name, the modules). */
  facts: SettingsFacts;
  /** The company and person the facts belong to. */
  scope: string;
  single?: boolean;
  /** What the page has for the moment (an update waiting, the trial's end): under the part's heading, so the columns reach the top bar. */
  notices?: React.ReactNode;
  children: React.ReactNode;
}) {
  const params = useSearchParams();
  const section = params.get("section");
  const step = params.get("step");
  const mark = params.get("mark");
  // The options are a new object on every draw of the page: the structure is built again only when their content changes.
  const optionsKey = JSON.stringify(options);
  const { areas, tabs, icons } = useMemo(() => {
    const read = JSON.parse(optionsKey) as SettingsTabOptions;
    return { areas: settingsAreas(read), tabs: settingsTabDefs(read), icons: new Map(settingsTabs(read).map((tab) => [tab.key, tab.icon])) };
  }, [optionsKey]);
  const place = settingsPlaceNow(areas, tabs, view, section, step);
  const tasks = useMemo(() => settingsTasks(areas), [areas]);
  const walk = settingsTaskNow(tasks, params.get("guide"), params.get("gstep"));
  const [query, setQuery] = useState("");
  const hits = useMemo(() => searchSettings(areas, query), [areas, query]);
  useLayoutEffect(() => { settingsFactsScope(scope); }, [scope]);
  const known = { ...useSettingsFacts(), ...facts };

  const openId = single && place ? place.shown?.id ?? null : null;
  // An address the list does not know (a page that is no part here, or the person's areas not read yet) shows the page whole.
  const chosen = Boolean(!place || place.named || walk || !single);
  const pane = useRef<HTMLDivElement | null>(null);
  // A part that the list names but the page does not draw (a card its own rule left out) would be an empty pane: then the
  // whole page is shown, as before the list.
  const [whole, setWhole] = useState("");
  const ownPage = params.get("person") ?? params.get("invitation") ?? params.get("account") ?? "";
  const paneKey = `${view}:${openId ?? ownPage}`;
  useEffect(() => {
    if (!openId || !pane.current) return;
    const timer = window.setTimeout(() => {
      const parts = pane.current?.querySelectorAll("[data-settings-part]") ?? [];
      if (parts.length && ![...parts].some((part) => !part.closest("[hidden]"))) setWhole(paneKey);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [openId, paneKey]);

  // A new part starts at its top: the pane on a wide screen, the page itself where the part is a screen of its own.
  const walkKey = walk ? `${walk.task.id}:${walk.index}` : "";
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    const element = pane.current;
    if (!element) return;
    element.scrollTop = 0;
    const list = element.previousElementSibling;
    const panes = window.getComputedStyle(element).overflowY === "auto";
    if (!panes && chosen && list instanceof HTMLElement && window.getComputedStyle(list).display === "none") window.scrollTo(0, 0);
  }, [paneKey, walkKey, chosen]);

  // The breadcrumbs end with the part the address names (Inställningar › Arbetssätt › Priser och offert); Kopplingar names its own, and so do
  // the parts with an address of their own.
  useSubPageTrail(place?.named && place.area.key !== "advanced" && !OWN_CRUMB.includes(view) ? { label: place.named.title, href: settingsAreaHref(place.area.key) } : null);
  const marked = markedItem(place?.shown ?? null, mark);
  useMarkSetting(pane, marked ? marked.find ?? marked.label : null, `${paneKey}:${mark ?? ""}:${walkKey}`);

  const taskNow = walk?.task.id ?? null;
  const row = "touch-target flex w-full min-w-0 items-center gap-2 rounded-md px-3 text-left text-sm outline-none transition-colors hover:bg-[var(--surface-hover)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
  const group = "px-3 pb-1 pt-3 text-xs font-bold uppercase tracking-wide text-muted-foreground";

  const list = <>
    {query.trim() ? <div className="pt-2" data-testid="settings-hits" role="region" aria-label="Sökträffar" aria-live="polite">
      {hits.length ? <ul className="space-y-0.5">{hits.map((hit) => <li key={`${hit.area.key}:${hit.part.id}:${hit.item?.id ?? ""}`}>
        <Link href={hit.href} scroll={false} data-keep-scroll="" className={cn(row, "py-2")} data-testid="settings-hit" data-part={hit.part.id} data-setting={hit.item?.id} onClick={() => setQuery("")}>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{hit.item?.label ?? hit.part.title}</span>
            <span className="block truncate text-xs text-muted-foreground">{hit.area.label} › {hit.part.title}{hit.item?.help ? ` · ${hit.item.help}` : ""}</span>
          </span>
        </Link>
      </li>)}</ul> : <p className="px-3 py-3 text-sm text-muted-foreground" data-testid="settings-no-hits">Ingen inställning matchar. Prova ett annat ord.</p>}
    </div> : <div>
      {tasks.length ? <section aria-label="Vanliga uppgifter" data-testid="settings-tasks">
        <p className={group}>Vanliga uppgifter</p>
        <ul>{tasks.map((task) => <li key={task.id}>
          <Link href={settingsTaskHref(task, task.id === "two-step" && known.twoStep ? 1 : 0)} scroll={false} data-keep-scroll="" aria-current={task.id === taskNow ? "true" : undefined} data-testid="settings-task" data-task={task.id}
            className={cn(row, "min-h-9 py-1.5", task.id === taskNow && "bg-secondary font-semibold")}>
            <ListChecks className="size-4 shrink-0 text-primary" aria-hidden="true" /><span className="min-w-0 flex-1 truncate" data-menu-text="" title={task.title}>{task.title}</span>
            {task.steps.length > 1 ? <span className="shrink-0 text-xs font-normal text-muted-foreground">{task.steps.length} steg</span> : null}
          </Link>
        </li>)}</ul>
      </section> : null}
      {(["mine", "company"] as const).map((scopeKey) => {
        const inScope = areas.filter((area) => area.scope === scopeKey);
        if (!inScope.length) return null;
        return <section key={scopeKey} aria-label={SETTINGS_SCOPE_LABEL[scopeKey]}>
          <p className={group}>{SETTINGS_SCOPE_LABEL[scopeKey]}</p>
          <ul className="space-y-1">{inScope.map((area) => <AreaRows key={area.key} area={area} icon={icons.get(area.key)} open={area.key === place?.area.key}
            current={taskNow ? null : place?.marked?.id ?? null} status={settingsAreaStatus(area, known)} partStatus={(partId) => settingsPartStatus(area.key, partId, known)} rowClass={row} />)}</ul>
        </section>;
      })}
    </div>}
  </>;
  const tools = <ListSearch label="Sök inställning" placeholder="Sök inställning" value={query} onChange={setQuery} testId="settings-search"
    onKeyDown={(event) => { if (event.key === "Escape" && query) { event.preventDefault(); setQuery(""); } }} />;

  // Folded in: one icon per area – the area's first part, the open area marked.
  const rail = areas.map((area) => {
    const first = area.parts[0];
    return <SubMenuRailLink key={area.key} href={first ? settingsPartHref(area.key, first.id) : settingsAreaHref(area.key)} label={area.label} icon={icons.get(area.key)}
      current={!taskNow && area.key === place?.area.key} testId="settings-rail-area" itemKey={area.key} />;
  });

  return <SubMenu title="Inställningar" name="listan med inställningar" foldKey="settings.list" chosen={chosen} testId="settings-shell" contentRef={(element) => { pane.current = element; element?.setAttribute("data-page-host", ""); element?.setAttribute("data-settings-pane", ""); }}
    tools={tools} list={list} rail={rail} ids={{ nav: "settings-nav", title: "settings-list-title", top: "settings-list-head", fold: "settings-fold", unfold: "settings-unfold", scroll: "settings-list-scroll", rail: "settings-rail" }}>
    {/* The way back to the list where a part is a screen of its own (hidden beside the list on a wide screen).
        An opened person, invitation or account has its own Tillbaka,
        to the page; Operatörskonton itself leads back to its area (2026-12-13). */}
    {single || !ownPage ? <div className="split-panes-narrow mb-4"><PageBackButton href={settingsAreaHref(place?.area.key ?? "settings")} label={single ? "Alla inställningar" : place?.area.label ?? "Inställningar"} testId="settings-back" /></div> : null}
    {/* A guided task's bar stands under the page's top row (the place a tab row has), so the row keeps its place. */}
    <SectionTabsPlacement tabs={walk || notices ? <>{walk ? <TaskBar task={walk.task} index={walk.index} doneHref={settingsPartHref(walk.task.steps[walk.index].area, walk.task.steps[walk.index].part)} /> : null}{notices}</> : null}>
      <SettingsOpenPart value={whole === paneKey ? null : openId}>{children}</SettingsOpenPart>
    </SectionTabsPlacement>
  </SubMenu>;
}

/** One area in the list: its row (the area's own address), the line on how it stands and – for the open area – its parts.
 *  The link is named by all it shows, the area and its status line: a name that left the line out was not what a person who
 *  speaks to the computer sees (WCAG 2.5.3; tests/accessibility-axe.browser.cjs). */
function AreaRows({ area, icon: Icon, open, current, status, partStatus, rowClass }: { partStatus: (partId: string) => SettingsPartStatus | null; area: SettingsArea; icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>; open: boolean; current: string | null; status: string; rowClass: string }) {
  return <li data-testid="settings-area" data-area={area.key}>
    <Link href={settingsAreaHref(area.key)} scroll={false} data-keep-scroll="" aria-expanded={open} data-testid={`settings-area-${area.key}`} className={cn(rowClass, "items-start py-1.5")}>
      {Icon ? <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold" data-menu-text="">{area.label}</span>
        <span className="block truncate text-xs font-normal text-muted-foreground" title={status} data-testid="settings-area-status">{status}</span>
      </span>
    </Link>
    {open ? <ul className="mt-0.5 space-y-0.5" data-testid="settings-parts">{area.parts.map((part) => <li key={part.id}>
      <Link href={settingsPartHref(area.key, part.id)} scroll={false} data-keep-scroll="" aria-current={part.id === current ? "page" : undefined} data-testid="settings-part-link" data-part={part.id}
        className={cn(rowClass, "min-h-8 py-1.5 pl-9", part.id === current && "bg-secondary font-semibold")}>
        <span className="min-w-0 flex-1 truncate" data-menu-text="" title={part.title}>{part.title}</span>
        <PartStatus status={partStatus(part.id)} />
      </Link>
    </li>)}</ul> : null}
  </li>;
}

/** A part's own state on its row (Kopplingar's areas: Påslagen, Av, Behöver åtgärd), the same pill as the lists' status. */
function PartStatus({ status }: { status: SettingsPartStatus | null }) {
  if (!status) return null;
  return <span className={cn("inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-xs font-medium", indicatorBadge(status.tone))} title={status.detail} data-testid="settings-part-status">{status.label}</span>;
}

/**
 * A guided task over the open part: one quiet row – the step, what to do here, and the way on (2026-12-14; before, a card with a
 * progress bar that pushed the setting down). The setting itself is marked, so nothing more is said about it.
 */
function TaskBar({ task, index, doneHref }: { task: SettingsTask; index: number; doneHref: string }) {
  const step = task.steps[index];
  const last = index === task.steps.length - 1;
  return <section aria-label={task.title} className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-primary/25 bg-primary/5 py-1.5 pl-3 pr-1.5" data-testid="settings-task-bar" data-task={task.id} data-step={index + 1}>
    <span className="shrink-0 text-xs font-semibold tabular-nums text-primary">Steg {index + 1} av {task.steps.length}</span>
    <p className="min-w-0 flex-1 basis-60 text-sm leading-5" data-testid="settings-task-text">{step.text}</p>
    <div className="ml-auto flex shrink-0 items-center gap-1">
      {index > 0 ? <Button asChild variant="ghost" size="sm"><Link href={settingsTaskHref(task, index - 1)} scroll={false} data-keep-scroll="" data-testid="settings-task-previous">Tillbaka</Link></Button> : null}
      {last ? <Button asChild size="sm"><Link href={doneHref} scroll={false} data-keep-scroll="" data-testid="settings-task-done"><Check aria-hidden="true" />Klar</Link></Button>
        : <Button asChild size="sm"><Link href={settingsTaskHref(task, index + 1)} scroll={false} data-keep-scroll="" data-testid="settings-task-next">Nästa</Link></Button>}
      {last ? null : <Button asChild variant="ghost" size="icon-sm"><Link href={doneHref} scroll={false} data-keep-scroll="" aria-label="Avsluta" title="Avsluta" data-testid="settings-task-close"><X aria-hidden="true" /></Link></Button>}
    </div>
  </section>;
}

const plain = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Marks the setting a search hit or a task step names: the first visible label, heading or button in the open part that starts
 * with the setting's text gets a ring for a few seconds, and the pane rolls so that it is in view – the pane, never the window
 * on a wide screen. The cards read their content after the page is drawn, so the text is looked for again while the pane
 * changes, for a few seconds, and never after the person has touched, scrolled or typed. Display only.
 */
function useMarkSetting(pane: React.RefObject<HTMLDivElement | null>, text: string | null, key: string) {
  useEffect(() => {
    const root = pane.current;
    if (!text || !root || typeof window === "undefined") return;
    return markSetting(root, text);
  }, [pane, text, key]);
}

function markSetting(root: HTMLElement, text: string): () => void {
  const want = plain(text);
  let found: HTMLElement | null = null;
  const look = () => {
    if (found) return;
    let best: HTMLElement | null = null;
    for (const element of root.querySelectorAll<HTMLElement>("label, legend, h2, h3, h4, summary, button, a, dt, p, span, [data-slot='card-title']")) {
      if (!element.offsetParent || element.closest("[hidden], [data-testid='settings-task-bar']")) continue;
      const own = plain(element.textContent ?? "");
      if (own.startsWith(want) && (!best || own.length < plain(best.textContent ?? "").length)) best = element;
    }
    if (!best) return;
    // A card's own heading stands for the whole card: the ring goes round the card, never tight round the heading (2026-12-14).
    found = best.closest<HTMLElement>("label") ?? best.closest(".panel-heading, [data-slot='card-header']")?.closest<HTMLElement>(".app-panel, [data-slot='card']") ?? best;
    found.classList.add("settings-mark");
    // Only when the setting is out of sight: what is already in view stays where it is.
    const scrolls = window.getComputedStyle(root).overflowY === "auto";
    const box = found.getBoundingClientRect();
    const frame = scrolls ? root.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    if (box.top >= frame.top && box.bottom <= frame.bottom - 16) return;
    if (scrolls) root.scrollTop += box.top - frame.top - root.clientHeight / 3;
    else found.scrollIntoView({ block: "center" });
  };
  const observer = new MutationObserver(look);
  observer.observe(root, { childList: true, subtree: true });
  const events = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
  const stopLooking = () => { observer.disconnect(); for (const event of events) window.removeEventListener(event, stopLooking); };
  for (const event of events) window.addEventListener(event, stopLooking, { passive: true });
  const giveUp = window.setTimeout(stopLooking, 5000);
  const unmark = window.setTimeout(() => found?.classList.remove("settings-mark"), 6000);
  look();
  return () => { stopLooking(); window.clearTimeout(giveUp); window.clearTimeout(unmark); found?.classList.remove("settings-mark"); };
}
