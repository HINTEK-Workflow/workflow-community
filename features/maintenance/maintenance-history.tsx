"use client";

import Link from "next/link";
import { ClipboardList, Route, TriangleAlert, Wrench, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ListGroup, ListRow } from "@/components/native/list";
import { Empty, RowsSkeleton, ShowMore } from "@/features/kfid/ui";
import { TabTop } from "./part-tab";
import { usePagedList } from "@/features/kfid/use-paged-list";
import { ChangeHistorySection } from "@/features/traceability/change-history";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { formatSwedish } from "@/lib/swedish-time";
import type { HistoryEntry, PartHistory } from "./maintenance-api";
import { historyAddress } from "./maintenance-reads";

/**
 * Historik (2026-11-27): the part's whole story in one list, newest first – work orders on it (with the kind of
 * maintenance, the stop and how many files), maintenance items without a work order, the deviation log entries its work
 * orders fix (only those the person may read), and the brister found on it in a driftrond (Åtgärdad direkt with its comment
 * and photo, or the work order it became). Every row opens where it lives. The server: lib/maintenance/follow-up-server.ts.
 */
const ICONS: Record<HistoryEntry["kind"], LucideIcon> = { order: ClipboardList, item: Wrench, deviation: TriangleAlert, finding: Route };
const href = (entry: HistoryEntry) => entry.kind === "deviation" ? `/?view=deviations&deviation=${encodeURIComponent(entry.deviationId ?? entry.id)}`
  : entry.kind === "item" ? `/?view=maintenance&item=${encodeURIComponent(entry.itemId ?? entry.id)}`
  // A brist opens its work order when it has one, else the round's protocol where it was written.
  : entry.kind === "finding" && !entry.workOrderId && entry.taskId ? `/?view=workflow_task&taskType=FORM&taskId=${encodeURIComponent(entry.taskId)}`
  : `/?view=workflow_task&taskType=WORK_ORDER&taskId=${encodeURIComponent(entry.workOrderId ?? entry.id)}`;
const day = (value: string) => formatSwedish(value, { dateStyle: "short" });
const photo = (id: string) => `/api/workflow-task-files/${encodeURIComponent(id)}`;

/** A brist's comment and photos under its row (Åtgärdad direkt: what was done, as the technician wrote it). */
function FindingExtra({ entry }: { entry: HistoryEntry }) {
  if (entry.kind !== "finding" || (!entry.comment && !entry.images?.length)) return null;
  return <div className="space-y-1.5 px-4 pb-2 sm:pl-[calc(6rem+1.75rem)]" data-testid="maintenance-history-finding">
    {entry.comment ? <p className="whitespace-pre-wrap text-xs [overflow-wrap:anywhere]">{entry.comment}</p> : null}
    {entry.images?.length ? <ul className="flex flex-wrap gap-1.5" aria-label={`Bilder: ${entry.title}`}>{entry.images.slice(0, 6).map((id) => <li key={id}>
      <a href={photo(id)} target="_blank" rel="noreferrer">
        {/* eslint-disable-next-line @next/next/no-img-element -- a private attachment behind the session */}
        <img src={photo(id)} alt="Bild från ronden" className="size-12 rounded-md border object-cover" loading="lazy" />
      </a>
    </li>)}</ul> : null}
  </div>;
}

export function PartHistoryTab({ partId }: { partId: string }) {
  const native = useNativeMode();
  // Visa fler (2026-12-05): newest first, a page at a time (lib/maintenance/follow-up-server.ts partHistory).
  const list = usePagedList<HistoryEntry, PartHistory>(historyAddress(partId), { keyOf: (entry) => `${entry.kind}:${entry.id}` });
  const entries = list.items;
  // Ändringshistorik (K3.2, 2026-11-27): the machine's own changes – name, status, place, hours – under its story, read on request.
  const changes = <div className="border-t pt-3"><ChangeHistorySection type="MACHINE" id={partId} /></div>;
  if (list.error && !entries?.length) return <p role="alert" className="notice text-destructive">{list.error}</p>;
  if (!entries) return <RowsSkeleton rows={4} label="Hämtar historiken…" />;
  if (!entries.length) return <div className="space-y-3"><div data-testid="maintenance-history-empty"><Empty title="Ingen historik än" description="Arbetsordrar, underhållsposter, avvikelser och brister från ronder på delen hamnar här." /></div>{native ? null : changes}</div>;
  const top = <TabTop help="Delen och allt under den, senaste först. Bilder och filer finns i arbetsordrarna." />;
  const more = <ShowMore shown={entries.length} total={list.total} hasMore={list.hasMore} busy={list.moreBusy} onMore={() => void list.more()} native={native} testId="maintenance-history-more" />;
  if (native) return <div className="space-y-3" data-testid="maintenance-history">
    {top}
    <ListGroup>{entries.map((entry) => <ListRow key={`${entry.kind}:${entry.id}`} type="maintenance" icon={ICONS[entry.kind]} title={entry.title}
      subtitle={[day(entry.at), entry.status, entry.line, entry.kind === "finding" ? entry.comment : ""].filter(Boolean).join(" · ")} href={href(entry)} testId="maintenance-history-row" />)}</ListGroup>
    {more}
  </div>;
  return <div className="space-y-3" data-testid="maintenance-history">
    {top}
    <ul className="-mx-4 divide-y border-y text-sm" aria-busy={list.busy}>{entries.map((entry) => {
      const Icon = ICONS[entry.kind];
      return <li key={`${entry.kind}:${entry.id}`}>
        <Link href={href(entry)} className="grid w-full gap-1 px-4 py-2 hover:bg-muted sm:grid-cols-[6rem_minmax(0,1fr)_auto] sm:items-center" data-testid="maintenance-history-row" data-kind={entry.kind}>
          <span className="text-xs tabular-nums text-muted-foreground">{day(entry.at)}</span>
          <span className="min-w-0"><span className="flex items-center gap-1.5 font-medium"><Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="truncate">{entry.title}</span></span>
            {entry.line ? <span className="block truncate text-xs text-muted-foreground">{entry.line}</span> : null}</span>
          <span><Badge variant="outline" className={indicatorBadge(entry.tone)}>{entry.status}</Badge></span>
        </Link>
        <FindingExtra entry={entry} />
      </li>;
    })}</ul>
    {more}
    {changes}
  </div>;
}
