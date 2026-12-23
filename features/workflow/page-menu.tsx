"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PageBackButton, SectionTabsPlacement, useSectionTabIntro } from "@/components/page-shell";
import { SubMenu, SubMenuRailLink } from "@/components/sub-menu";
import { useRollToPart } from "@/features/workflow/section-tabs";
import { cn } from "@/lib/utils";
import { MenuPartsContext, type MenuParts } from "@/features/workflow/menu-parts";

/** One page in the list: its name, one line on what it is for, and – under the open page – the pages it has of its own. */
export type PageMenuRow = {
  key: string; href: string; label: string; description?: string; icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>; testId?: string;
  /** The heading the row stands under (Mer, 2026-12-21); the rows of a heading follow each other. */
  group?: string;
  /** `testId`: the page's tab's test id, which the sub-menu's row carries as `menu-<testId>`. */
  pages?: readonly { href: string; label: string; current: boolean; testId?: string }[];
};

/** Address values that open something of its own under a page (an agent, an issue, a company): the pane then starts at its top,
 *  and the thing has its own way back. */
const OWN_PAGE = ["mission", "post", "issue", "companyId", "tool", "person", "new", "edit"] as const;
/** The branch (and its parts) last rolled out per menu, so a branch rolls out only when it opens (kept while the app is open). */
const unfolded = new Map<string, string>();
const unfoldedParts = new Map<string, string>();

/**
 * Undermenyn för en huvudsida med flera sidor (2026-12-13: "Bygg även om prodadmin och mer så dessa huvudsidor får samma
 * list / menysystem som inställningar"): the pages in the app's sub-menu (components/sub-menu.tsx, the same component as
 * Inställningar and Underhåll) beside the open page, which stands whole and unchanged. The list stays on every page under it,
 * also when something in the page is opened. Narrower than the two columns the list is the first screen (`chosen` false: the
 * address names no page) and the page the second, with the way back. A phone keeps its own rows and picker.
 */
export function PageMenuShell({ title, name, foldKey, rows, current, chosen, backHref, intro = null, part = null, place = null, notices = null, testId, navTestId, children }: {
  title: string;
  /** What folds: "listan med …". */
  name: string;
  foldKey: string; rows: readonly PageMenuRow[]; current: string | null; chosen: boolean;
  /** Where the list alone is, on a narrow screen. */
  backHref: string;
  /** The open page's sentence, for a page whose heading has none of its own. */
  intro?: string | null;
  /** The part of the page the address names (?section=). */
  part?: string | null;
  /** Something of its own that is open on the page and has its own way back (a service on Tjänster och nycklar). */
  place?: string | null;
  notices?: ReactNode; testId: string; navTestId?: string; children: ReactNode;
}) {
  const params = useSearchParams();
  // The open page's own parts (AI-kostnad's, Kalkylatorns …), handed over by its tab row (features/workflow/menu-parts.tsx).
  const [parts, setParts] = useState<MenuParts | null>(null);
  const own = OWN_PAGE.map((key) => params.get(key) ?? "").join("|");
  const opened = own.replaceAll("|", "") !== "" || Boolean(place);
  const pane = useRef<HTMLDivElement | null>(null);
  const first = useRef(true);
  const pageKey = `${current ?? ""}:${own}:${place ?? ""}`;
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    if (pane.current) pane.current.scrollTop = 0;
  }, [pageKey]);

  // Mjukare utrullning (2026-12-15): a branch's rows roll out only when it opens, never again on every page inside it.
  const branchKey = `${foldKey}:${current ?? ""}`;
  const partsKey = `${branchKey}:${parts?.label ?? ""}`;
  const branchFresh = unfolded.get(foldKey) !== branchKey;
  const partsFresh = unfoldedParts.get(foldKey) !== partsKey;
  useEffect(() => { unfolded.set(foldKey, branchKey); }, [foldKey, branchKey]);
  useEffect(() => { if (parts) unfoldedParts.set(foldKey, partsKey); }, [foldKey, partsKey, parts]);
  const row = "touch-target flex w-full min-w-0 items-center gap-2 rounded-md px-3 text-left text-sm outline-none transition-colors hover:bg-[var(--surface-hover)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
  const partRows = (indent: string) => parts && parts.items.length > 1 ? <ul className={cn("mt-0.5 space-y-0.5", partsFresh && "menu-unfold")} aria-label={parts.label} data-testid="page-menu-parts">{parts.items.map((part) => {
    const here = part.key === parts.current;
    return <li key={part.key}>
      <button type="button" onClick={() => parts.select(part.key)} aria-current={here ? "page" : undefined} data-testid={part.testId ? `menu-${part.testId}` : "page-menu-part"} data-part={part.key}
        className={cn(row, "min-h-8 py-1.5", indent, here && "bg-secondary font-semibold")}>
        <span className="min-w-0 flex-1 truncate" data-menu-text="">{part.label}</span>
      </button>
    </li>;
  })}</ul> : null;
  const rowList = (shown: readonly PageMenuRow[], label?: string) => <ul className={cn("space-y-1", !label && "pt-2")} aria-label={label}>{shown.map(({ icon: Icon, ...item }) => {
    const open = item.key === current;
    const pages = open ? item.pages ?? [] : [];
    return <li key={item.key}>
      <Link href={item.href} scroll={false} data-keep-scroll="" aria-current={open ? "page" : undefined} data-testid={item.testId}
        className={cn(row, "items-start py-1.5", open && "bg-secondary")}>
        {Icon ? <Icon className={cn("mt-0.5 size-4 shrink-0", open ? "text-primary" : "text-muted-foreground")} aria-hidden="true" /> : null}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold" data-menu-text="" data-testid="page-menu-label">{item.label}</span>
          {item.description ? <span className="block truncate text-xs font-normal text-muted-foreground" title={item.description}>{item.description}</span> : null}
        </span>
      </Link>
      {pages.length > 1 ? <ul className={cn("mt-0.5 space-y-0.5", branchFresh && "menu-unfold")}>{pages.map((page) => <li key={page.href}>
        <Link href={page.href} scroll={false} data-keep-scroll="" aria-current={page.current ? "page" : undefined} data-testid={page.testId ? `menu-${page.testId}` : "page-menu-page"} className={cn(row, "min-h-8 py-1.5 pl-9", page.current && "bg-secondary font-semibold")}>
          <span className="min-w-0 flex-1 truncate" data-menu-text="">{page.label}</span>
        </Link>
        {page.current ? partRows("pl-14 text-[0.8125rem]") : null}
      </li>)}</ul> : open ? partRows("pl-9") : null}
    </li>;
  })}</ul>;
  const groups = [...new Set(rows.map((item) => item.group))];
  const list = groups.length > 1 || groups[0] ? <>{groups.map((group) => <div key={group ?? ""}>
    {group ? <p className="px-3 pb-1 pt-3 text-xs font-bold uppercase tracking-wide text-muted-foreground" aria-hidden="true" data-testid="page-menu-group">{group}</p> : null}
    {rowList(rows.filter((item) => item.group === group), group)}
  </div>)}</> : rowList(rows);
  const rail = rows.map((item) => <SubMenuRailLink key={item.key} href={item.href} label={item.label} icon={item.icon} current={item.key === current} itemKey={item.key} />);

  return <SubMenu title={title} name={name} foldKey={foldKey} chosen={chosen} testId={testId} contentRef={(element) => { pane.current = element; element?.setAttribute("data-page-host", ""); }} list={list} rail={rail} ids={navTestId ? { nav: navTestId } : undefined}>
    {opened ? null : <div className="split-panes-narrow mb-4"><PageBackButton href={backHref} label={title} testId="page-menu-back" /></div>}
    <MenuPartsContext.Provider value={setParts}>
      <SectionTabsPlacement tabs={<><OpenPage intro={intro} part={part} current={current ?? ""} />{notices}</>}>{children}</SectionTabsPlacement>
    </MenuPartsContext.Provider>
  </SubMenu>;
}

/** Gives the open page's heading its sentence and rolls to the part the address names, as the tab row did. Draws nothing. */
function OpenPage({ intro, part, current }: { intro: string | null; part: string | null; current: string }) {
  useSectionTabIntro(intro);
  useRollToPart(part, current);
  return null;
}
