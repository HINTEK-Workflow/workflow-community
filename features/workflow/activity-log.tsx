"use client";

import { useEffect, useId, useState } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { ListFilterBar } from "@/components/list-filter-bar";
import { DelayedSkeleton, RowsSkeleton } from "@/components/skeleton";
import { Button } from "@/components/ui/button";
import { Panel, ShowMore } from "@/features/kfid/ui";
import { usePagedList } from "@/features/kfid/use-paged-list";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { ACTIVITY_PERIODS, activityFiltered, activityHref, EMPTY_ACTIVITY_QUERY, groupActivity, type ActivityChoice, type ActivityGroup, type ActivityPage, type ActivityPeriod, type ActivityRow } from "@/lib/activity-log/model";
import { formatSwedish } from "@/lib/swedish-time";
import { cn } from "@/lib/utils";

/**
 * Loggar (2026-12-14: "logglistan går inte fälla ihop och går inte söka i, saknar sökfunktion som är för listvyer"): the one
 * list of a log – Installationens säkerhetslogg, Företagets säkerhetslogg, Min säkerhetslogg and Administrationshistorik. The same
 * search, filters and Visa fler as the list pages, all decided on the server over the whole log (lib/activity-log/); the same
 * event several times in a row is one row that opens. Newest first, always, so there is no sort.
 */
type LogSource = {
  /** The address the log is read from, e.g. "/api/security?part=log"; the server checks who may read it on every page. */
  source: string;
  testId: string;
  /** "Sök i …" – the name of the field for a screen reader. */
  searchLabel: string;
  empty?: string;
  /** Moves when something on the page has written to the log: it is read again. */
  revision?: number;
};

const stamp = (at: string) => formatSwedish(at, { dateStyle: "short", timeStyle: "short" });
const who = (row: ActivityRow) => [row.person, row.actor ? `av ${row.actor}` : ""].filter(Boolean).join(" · ");
const choice = (all: string, options: readonly ActivityChoice[]) => [{ value: "", label: all }, ...options];

export function ActivityLog({ source, testId, searchLabel, empty = "Inga händelser ännu.", revision = 0, onTotal }: LogSource & { /** How many there are in the whole log, for the card's heading. */ onTotal?: (total: number) => void }) {
  const native = useNativeMode();
  const [query, setQuery] = useState(EMPTY_ACTIVITY_QUERY);
  const choose = (change: Partial<typeof query>) => setQuery((current) => ({ ...current, ...change }));
  const list = usePagedList<ActivityRow, ActivityPage>(activityHref(source, query), { delayMs: query.q ? 250 : 0 });
  const { reload } = list;
  useEffect(() => { if (revision) void reload(); }, [revision, reload]);
  const filtered = activityFiltered(query);
  const total = list.total;
  useEffect(() => { if (!filtered && !list.busy && total !== undefined) onTotal?.(total); }, [filtered, list.busy, total, onTotal]);
  const types = list.data?.types ?? [];
  const people = list.data?.people ?? [];
  if (!list.items) return <DelayedSkeleton testId={`${testId}-loading`}><RowsSkeleton rows={5} label="Hämtar loggen…" /></DelayedSkeleton>;
  if (list.error && !list.items.length) return <p role="alert" className="notice text-destructive">{list.error}</p>;
  if (!filtered && !list.items.length) return <p className="text-sm text-muted-foreground" data-testid={testId}>{empty}</p>;
  const groups = groupActivity(list.items);
  return <div className="min-w-0 space-y-3" data-testid={testId}>
    <ListFilterBar testId={testId} label={`${searchLabel} och filtrera`}
      search={{ label: searchLabel, placeholder: "Sök händelse eller person", value: query.q, onChange: (q) => choose({ q }), testId: `${testId}-search` }}
      extras={[
        ...(types.length > 1 || query.type ? [{ key: "type", label: "Händelse", value: query.type, options: choice("Alla händelser", types), onChange: (type: string) => choose({ type }), testId: `${testId}-type` }] : []),
        ...(people.length > 1 || query.person ? [{ key: "person", label: "Person", value: query.person, options: choice("Alla personer", people), onChange: (person: string) => choose({ person }), testId: `${testId}-person` }] : []),
        { key: "period", label: "Period", value: query.period, options: ACTIVITY_PERIODS, onChange: (period: string) => choose({ period: period as ActivityPeriod }), testId: `${testId}-period` },
      ]} />
    {list.error ? <p role="alert" className="notice text-destructive">{list.error}</p> : null}
    {groups.length ? <ul className="divide-y rounded-lg border text-sm" aria-busy={list.busy || undefined} data-testid={`${testId}-rows`}>
      {groups.map((group) => <LogGroup key={group.key} group={group} />)}
    </ul> : <div className="notice">Inget matchar urvalet. Ändra filter eller sökning.</div>}
    <ShowMore always native={native} shown={list.items.length} total={total} noun="händelser" hasMore={list.hasMore} busy={list.moreBusy} onMore={() => void list.more()} testId={`${testId}-more`} />
  </div>;
}

/** One event, or the same event several times in a row: the newest with how many, and every time under it when opened. */
function LogGroup({ group: { row, rows } }: { group: ActivityGroup }) {
  const [open, setOpen] = useState(false);
  const timesId = useId();
  const concerns = who(row);
  return <li className="px-3 py-2" data-testid="log-row">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <span className="min-w-0 break-words">
        <span className={cn(row.detail && "font-medium")}>{row.title}</span>
        {row.detail ? <span className="text-muted-foreground"> · {row.detail}</span> : null}
        {concerns ? <span className="block text-xs text-muted-foreground">{concerns}</span> : null}
      </span>
      <span className="text-xs tabular-nums text-muted-foreground"><time dateTime={row.at}>{stamp(row.at)}</time>{row.client ? ` · ${row.client}` : ""}</span>
    </div>
    {rows.length > 1 ? <>
      <Button type="button" variant="ghost" size="sm" className="-ml-2 mt-1" aria-expanded={open} aria-controls={timesId} onClick={() => setOpen(!open)} data-testid="log-row-times">
        <ChevronDown className={cn(!open && "-rotate-90")} aria-hidden="true" />{rows.length} gånger i rad
      </Button>
      <ul id={timesId} hidden={!open} className="mt-1 space-y-0.5 pl-6 text-xs tabular-nums text-muted-foreground">{rows.map((item) => <li key={item.id}><time dateTime={item.at}>{stamp(item.at)}</time></li>)}</ul>
    </> : null}
  </li>;
}

/** The log as a card of its own: folded from the start as every log (docs/ui-system.md) except in a tab of its own (`startOpen`), the fold remembered, how many in the heading. */
export function ActivityLogPanel({ title, description, icon, foldKey, openWhen, startOpen = false, note, ...log }: LogSource & {
  title: string; description?: string; icon: LucideIcon; foldKey: string; /** The address asks for the log: it opens. */ openWhen?: boolean; /** The log is what the tab shows: it folds, but stands open from the start. */ startOpen?: boolean; note?: string;
}) {
  const [total, setTotal] = useState<number>();
  return <Panel icon={icon} title={title} description={description} count={total} foldKey={foldKey} collapsible defaultCollapsed={!startOpen} openWhen={openWhen}>
    <div className="space-y-3">
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      <ActivityLog {...log} onTotal={setTotal} />
    </div>
  </Panel>;
}
