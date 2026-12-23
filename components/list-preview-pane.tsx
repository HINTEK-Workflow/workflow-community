"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { PanelRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { RowsSkeleton } from "@/components/skeleton";

export type PreviewFact = { label: string; value: ReactNode };

/**
 * The column beside a list (components/list-split.tsx), the same for every list (2026-12-13): the kind of thing with Öppna and
 * Stäng in the page's top row, then the name, the marks, the facts and what belongs to it. It shows; changes are made on the thing's
 * own page, one press away. Escape closes it.
 */
export function ListPreviewPane({ kind, title, href, onOpen, focusKey, onClose, badges, error, loading, facts, controls, steps, children, testId, data }: {
  /** What it is, in the top row: "Offert". */
  kind: string;
  title: string;
  /** The thing's own page; without one (a report in Rapportarkiv, a round, a maintenance plan) there is no Öppna, and its buttons are in `controls`. */
  href?: string;
  /**
   * The page shows the thing itself, without asking the router (Förråd's article: Underhåll moves in the address only, use-set-query.ts):
   * a plain press on Öppna calls it; with Ctrl, Shift or the middle button the link is followed as usual.
   */
  onOpen?: () => void;
  /** Changes when it was opened with the keyboard: the heading takes the focus (a mouse press leaves it in the list). */
  focusKey: number;
  onClose: () => void;
  badges?: ReactNode;
  error?: string;
  /** The words of the grey rows while more is read ("Hämtar offerten…"). */
  loading?: string;
  facts?: readonly (PreviewFact | null | false)[];
  /** Between the heading and the facts (Arbetsordrar's Status). */
  controls?: ReactNode;
  /** Under the top row, outside what scrolls: where the thing stands in its work (a work order's steps). */
  steps?: ReactNode;
  children?: ReactNode;
  testId: string;
  data?: Record<`data-${string}`, string>;
}) {
  const heading = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => { if (focusKey) heading.current?.focus(); }, [focusKey]);
  const shown = (facts ?? []).filter((fact): fact is PreviewFact => Boolean(fact));
  return <aside className="work-split-pane" aria-label={`${kind}: ${title}`} data-testid={testId} {...data}
    onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented && !(event.target instanceof HTMLElement && event.target.closest("[role=dialog], [role=alertdialog], [role=menu], select"))) { event.preventDefault(); onClose(); } }}>
    <div className="work-split-pane-top">
      <p className="min-w-0 flex-1 truncate text-xs font-medium text-muted-foreground">{kind}</p>
      {href ? <Button asChild variant="ghost" size="sm"><Link href={href} data-testid={`${testId}-open`}
        onClick={onOpen ? (event) => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); onOpen(); } : undefined}>Öppna</Link></Button> : null}
      <IconButton size="icon-sm" label="Stäng" onClick={onClose} data-testid={`${testId}-close`}><X /></IconButton>
    </div>
    {steps}
    <div className="work-split-pane-scroll work-scroll-line" data-testid={`${testId}-scroll`}>
      <div className="grid gap-4 py-4 pl-6 pr-4">
        <div className="min-w-0">
          <h2 ref={heading} tabIndex={-1} className="break-words text-lg font-bold leading-snug outline-none" data-testid={`${testId}-title`}>{title}</h2>
          {badges ? <div className="mt-1.5 flex flex-wrap items-center gap-2">{badges}</div> : null}
        </div>
        {error ? <p role="alert" className="notice text-destructive">{error}</p> : null}
        {controls}
        {shown.length ? <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-t pt-4 text-sm">
          {shown.map((fact) => <div key={fact.label} className="min-w-0"><dt className="text-xs text-muted-foreground">{fact.label}</dt><dd className="break-words font-medium">{fact.value}</dd></div>)}
        </dl> : null}
        {loading && !error ? <RowsSkeleton rows={4} label={loading} /> : null}
        {children}
      </div>
    </div>
  </aside>;
}

export type PreviewRow = { id: string; name: string; note?: string; value?: ReactNode; href?: string };
/** Rows that belong to what is shown – a quote's lines, a customer's projects – under a small heading; nothing without rows. */
export function PreviewRows({ title, rows, total, foot, testId }: {
  title: string; rows: readonly PreviewRow[]; /** How many there are when not all are shown. */ total?: number;
  /** Sums under the rows. */ foot?: readonly PreviewFact[]; testId?: string;
}) {
  if (!rows.length) return null;
  return <section aria-label={title} className="overflow-hidden rounded-lg border bg-card" data-testid={testId}>
    <h3 className="border-b bg-[var(--table-head)] px-3 py-2 text-xs font-semibold text-muted-foreground">{title} ({total ?? rows.length})</h3>
    <ul className="divide-y text-sm">{rows.map((row) => <li key={row.id} className="flex min-w-0 items-center gap-3 px-3 py-2">
      <span className="min-w-0 flex-1">
        {row.href ? <Link href={row.href} className="block truncate font-medium text-primary hover:underline" title={row.name}>{row.name}</Link> : <span className="block truncate" title={row.name}>{row.name}</span>}
        {row.note ? <span className="block truncate text-xs text-muted-foreground">{row.note}</span> : null}
      </span>
      {row.value ? <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">{row.value}</span> : null}
    </li>)}</ul>
    {foot?.length ? <dl className="grid gap-1 border-t px-3 py-2.5 text-sm">{foot.map((sum) => <div key={sum.label} className="flex justify-between gap-3 last:font-semibold"><dt>{sum.label}</dt><dd className="tabular-nums">{sum.value}</dd></div>)}</dl> : null}
  </section>;
}

/** Free text of what is shown (a description, notes), as it was written. */
export const PreviewText = ({ children }: { children?: string | null }) => children?.trim() ? <p className="whitespace-pre-wrap break-words text-sm">{children}</p> : null;

/**
 * The pane while Förhandsvisning is on and nothing is chosen yet (2026-12-15: "Tom panel med en mening"): the same column
 * with one sentence, so the button visibly did something; Stäng turns Förhandsvisning off.
 */
export function EmptyPreviewPane({ onClose, testId = "list-preview-empty" }: { onClose: () => void; testId?: string }) {
  return <aside className="work-split-pane" aria-label="Förhandsvisning" data-testid={testId}>
    <div className="work-split-pane-top">
      <p className="min-w-0 flex-1 truncate text-xs font-medium text-muted-foreground">Förhandsvisning</p>
      <IconButton size="icon-sm" label="Stäng förhandsvisningen" onClick={onClose} data-testid={`${testId}-close`}><X /></IconButton>
    </div>
    <div className="grid flex-1 place-items-center p-6 text-center">
      <div className="max-w-64 space-y-2 text-muted-foreground">
        <PanelRight aria-hidden="true" className="mx-auto size-6" />
        <p className="text-sm">Välj en post i listan så visas den här.</p>
      </div>
    </div>
  </aside>;
}
