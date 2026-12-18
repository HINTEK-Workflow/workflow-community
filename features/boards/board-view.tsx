"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CalendarClock, Maximize2, Pencil } from "lucide-react";
import { createPortal } from "react-dom";
import { PageHeader, PageSkeleton, usePageTrail } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { Empty } from "@/features/kfid/ui";
import { useIsPhone } from "@/features/workflow/use-detail-level";
import { formatSwedish } from "@/lib/swedish-time";
import { useLoadEffect } from "@/lib/use-load-effect";
import { appImageUrl, boardHref, boardsGet, type BoardDetail, type BoardFeedAnswer, type BoardListItem } from "./boards-api";
import { ListPreviewPane, PreviewText } from "@/components/list-preview-pane";
import type { ListSplitPane } from "@/components/list-split";
import { usePreview } from "@/features/previews/register-previews";
import type { BoardLayout } from "@/lib/boards/model";
import { BoardImages } from "./board-card";
import { BoardGrid } from "./board-grid";
import { BoardPlayer, useFeedLoop, type PlayerFeed } from "./board-player";

/**
 * En tavla i appen (Tavlor etapp 1, 2026-11-18): the published version with its figures counted as the person looking (a card the
 * person may not see says so), Presentera for the whole screen without the app's frame, and Redigera for whoever may change it. On a
 * phone the cards stand under each other. The head is the list's (2026-11-19): the name in bold, the description under it and
 * the section's tabs under that (drawn by the shell, Tavlor marked), and the board's own buttons. No Tillbaka of its own (Enhetlighet,
 * 2026-12-08): the way back to the list is the shell's, as on every detail page – the trail and the round Tillbaka.
 */
/** The subtitle of a board without a description of its own (2026-11-19: "KPI-tavlor" where it helps). */
const BOARD_SUBTITLE = "KPI-tavla med nyckeltal, diagram och information.";

export function BoardView({ boardId }: { boardId: string }) {
  const [board, setBoard] = useState<BoardDetail | null>(null);
  const [failed, setFailed] = useState("");
  const [presenting, setPresenting] = useState(false);
  const phone = useIsPhone();
  const load = useCallback(async () => {
    try { setBoard(await boardsGet<BoardDetail>(`part=board&id=${encodeURIComponent(boardId)}`)); }
    catch (error) { setFailed(error instanceof Error ? error.message : "Tavlan kunde inte läsas."); }
  }, [boardId]);
  useLoadEffect(load);
  usePageTrail({ heading: board?.name });
  const readFeed = useCallback(() => boardsGet<BoardFeedAnswer>(`part=feed&id=${encodeURIComponent(boardId)}`), [boardId]);
  const live = useFeedLoop(readFeed, 30_000, { isFinal: (error) => [403, 404].includes((error as { status?: number }).status ?? 0) });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const tick = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(tick); }, []);
  if (failed) return <div className="space-y-4"><PageHeader title="Tavla" description={BOARD_SUBTITLE} /><p className="notice" role="alert">{failed}</p></div>;
  if (!board) return <PageSkeleton label="Hämtar tavlan…" panels={1} />;
  const published = board.published;
  const present = async () => {
    setPresenting(true);
    try { await document.documentElement.requestFullscreen?.(); } catch { /* the overlay covers the window anyway */ }
  };
  const close = () => {
    setPresenting(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  };
  const feed: PlayerFeed | null = published && live.data ? { boards: [{ id: board.id, name: board.name, layout: published.layout, cards: live.data.cards }], seconds: 0, at: live.data.at } : null;
  return <div className="space-y-4" data-testid="board-view">
    <PageHeader title={board.name} description={board.description || BOARD_SUBTITLE} actions={<>
      {board.canEdit ? <Button asChild variant="outline"><Link href={boardHref(board.id, true)}><Pencil aria-hidden="true" />Redigera</Link></Button> : null}
      {published ? <Button type="button" onClick={() => void present()} data-testid="board-present"><Maximize2 aria-hidden="true" />Presentera</Button> : null}
    </>}>
      {published ? <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"><CalendarClock className="size-4" aria-hidden="true" />Version {published.number}, publicerad {formatSwedish(published.publishedAt, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</p> : null}
    </PageHeader>
    {!published ? <div className="rounded-xl border bg-card"><Empty title="Tavlan är inte publicerad"description={board.canPublish ? "Fasta skärmar och delade länkar visar bara publicerade tavlor. Öppna tavlan i redigeraren, förhandsgranska den där och välj Publicera när den är klar." : "Fasta skärmar och delade länkar visar bara publicerade tavlor. Den syns här när den har publicerats."}>
      {board.canEdit ? <Button asChild><Link href={boardHref(board.id, true)}><Pencil aria-hidden="true" />Redigera</Link></Button> : null}
    </Empty></div>
      : <BoardImages url={appImageUrl}>
        <div className="rounded-xl border bg-muted/30 p-1.5">
          <BoardGrid layout={published.layout} feed={live.data?.cards ?? null} mode={phone ? "stack" : "frame"} now={now} />
        </div>
      </BoardImages>}
    {presenting && published ? createPortal(<div className="fixed inset-0 z-[80]"><BoardPlayer feed={feed} imageUrl={appImageUrl} lostSince={live.lostSince} onReload={() => void live.refresh()} onClose={close} title={board.name} /></div>, document.body) : null}
  </div>;
}

/**
 * Förhandsvisningen bredvid Tavlor (2026-12-15): the published board itself, small, with its figures counted once as the person
 * looking (the board's own page reads the same; no 30-second loop here), and when it was published. A board not yet published says so.
 */
const publishedText = (published: { number: number; publishedAt: string }) => "Version " + published.number + ", " + formatSwedish(published.publishedAt, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const changedText = (item: BoardListItem) => item.updatedBy + ", " + formatSwedish(item.updatedAt, { day: "numeric", month: "short" });
export function BoardPane({ open, known }: { open: ListSplitPane; known: BoardListItem | null }) {
  const id = new URL(open.href, "http://local").searchParams.get("board") ?? "";
  const { data: board, error } = usePreview<BoardDetail>(`/api/boards?part=board&id=${encodeURIComponent(id)}`);
  const published = board?.published ?? null;
  return <ListPreviewPane kind="Tavla" title={board?.name ?? known?.name ?? "Tavla"} {...open} error={error} loading={board ? undefined : "Hämtar tavlan…"} testId="board-pane"
    facts={board ? [published ? { label: "Publicerad", value: publishedText(published) } : null,
      known?.updatedBy ? { label: "Senast ändrad av", value: changedText(known) } : null] : undefined}>
    <PreviewText>{board?.description}</PreviewText>
    {board && !published ? <p className="notice text-sm" data-testid="board-pane-draft">Tavlan är inte publicerad. Skärmar och länkar visar bara publicerade tavlor.</p> : null}
    {published ? <BoardPaneFigures id={id} layout={published.layout} /> : null}
  </ListPreviewPane>;
}

function BoardPaneFigures({ id, layout }: { id: string; layout: BoardLayout }) {
  const { data } = usePreview<BoardFeedAnswer>(`/api/boards?part=feed&id=${encodeURIComponent(id)}`);
  const [now] = useState(() => Date.now());
  return <BoardImages url={appImageUrl}>
    <div className="rounded-xl border bg-muted/30 p-1.5" data-testid="board-pane-grid"><BoardGrid layout={layout} feed={data?.cards ?? null} mode="frame" now={now} testId="board-pane-board" /></div>
  </BoardImages>;
}
