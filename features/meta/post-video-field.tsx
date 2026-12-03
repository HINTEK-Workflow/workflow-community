"use client";

import { useEffect, useRef, useState } from "react";
import { Film, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import type { PostView } from "@/lib/meta/server";
import { POST_VIDEO_MAX_BYTES, videoSummary } from "@/lib/meta/video";
import { uploadVideoFile, type PieceAnswer } from "@/lib/youtube/piece-upload";

type FilmChoice = { id: string; title: string; size: number | null; createdAt: string };

/** The editor's player and the preview's: the post's own film through the app's own server (never another host). */
export const postVideoHref = (post: Pick<PostView, "id" | "video">) => (post.video ? `/api/meta/posts?video=${encodeURIComponent(post.id)}&v=${post.video.version}` : null);

/**
 * Film i inlägg (2026-11-28, built 2026-11-29): one film instead of the pictures – chosen among the company's films under
 * Filmer (a copy of its file) or uploaded as an mp4 in pieces of 2 MB, the same way as the films under Filmer. The server reads the
 * file and says at once when it does not fit (format, shape, length, size); each channel's own limits are shown as the reason
 * Publicera is greyed. Ta bort filmen makes it a post with pictures again.
 */
export function PostVideoField({ post, disabled, onSaved }: { post: PostView; disabled: boolean; onSaved: (post: PostView) => void }) {
  const [films, setFilms] = useState<FilmChoice[]>([]);
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const stop = useRef(false);
  const [confirm, confirmElement] = useConfirm();
  useEffect(() => {
    let active = true;
    void api<{ films: FilmChoice[] }>("/api/meta/posts?films=1", { cache: "no-store" }).then((result) => { if (active) setFilms(result.films); }).catch(() => undefined);
    return () => { active = false; stop.current = true; };
  }, []);

  const run = async (work: () => Promise<PostView>) => {
    setBusy(true); setError("");
    try { onSaved(await work()); } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); setShare(null); setNotice(""); if (file.current) file.current.value = ""; }
  };
  const upload = (picked: File | undefined) => {
    if (!picked) return;
    if (picked.type && picked.type !== "video/mp4") { setError("Filmen ska vara en mp4-fil."); if (file.current) file.current.value = ""; return; }
    if (picked.size > POST_VIDEO_MAX_BYTES) { setError(`Filmen får vara högst ${Math.round(POST_VIDEO_MAX_BYTES / 1024 / 1024)} MB.`); if (file.current) file.current.value = ""; return; }
    stop.current = false;
    setShare(0);
    void run(() => uploadVideoFile<PostView>(post.id, picked, { address: "/api/meta/posts", request: (url, init) => api<PieceAnswer<PostView>>(url, init, { change: false }) },
      { progress: setShare, notice: setNotice, stopped: () => stop.current }));
  };
  const choose = (filmId: string) => { if (filmId) void run(async () => (await api<{ post: PostView }>("/api/meta/posts", { method: "POST", body: JSON.stringify({ action: "video-film", id: post.id, filmId }) })).post); };
  // Spara-regeln (2026-12-02: inget tas bort utan fråga): the film is saved at once, so Ta bort filmen asks first.
  const remove = async () => {
    if (!(await confirm({ title: "Ta bort filmen?", message: `Filmen tas bort från inlägget, och inlägget visar bilden igen.${post.video?.source === "film" ? " Filmen under Filmer finns kvar." : " Det går inte att ångra."}`, confirmLabel: "Ta bort", tone: "danger" }))) return;
    await run(async () => (await api<{ post: PostView }>("/api/meta/posts", { method: "POST", body: JSON.stringify({ action: "video-remove", id: post.id }) })).post);
  };

  const video = post.video;
  // One column that never grows past the card: a long film name in the list must not widen the card over the preview (2026-11-29).
  return <div className="field-stack grid-cols-[minmax(0,1fr)]" data-testid="post-video">
    {confirmElement}
    <p className="text-xs text-muted-foreground" data-testid="post-video-state">{video
      ? `${video.source === "film" ? "Från Filmer" : "Uppladdad"}: ${video.name}. ${videoSummary(video.meta, video.size)}.`
      : "Ingen film. Inlägget visar bilden. Välj en film om inlägget ska bli en reel på Instagram och Facebook och en video på LinkedIn."}</p>
    <div className="flex flex-wrap items-center gap-2">
      {films.length ? <select className="form-select h-9 w-full min-w-0 max-w-full" value="" disabled={disabled || busy} aria-label="Välj bland Filmer" onChange={(event) => choose(event.target.value)} data-testid="post-video-film">
        <option value="">Välj bland Filmer…</option>
        {films.map((film) => <option key={film.id} value={film.id}>{film.title}</option>)}
      </select> : null}
      <input ref={file} type="file" accept="video/mp4" className="sr-only" aria-label="Ladda upp en film" onChange={(event) => upload(event.target.files?.[0])} data-testid="post-video-file" />
      <Button type="button" variant="outline" size="sm" disabled={disabled || busy} onClick={() => file.current?.click()} data-testid="post-video-upload"><Upload />{video ? "Byt film" : "Ladda upp film"}</Button>
      {video ? <Button type="button" variant="ghost" size="sm" disabled={disabled || busy} onClick={() => void remove()} data-testid="post-video-remove"><X />Ta bort filmen</Button> : null}
      {busy && share !== null ? <Button type="button" variant="ghost" size="sm" onClick={() => { stop.current = true; }} data-testid="post-video-stop">Avbryt</Button> : null}
    </div>
    {busy ? <p className="text-xs text-muted-foreground" role="status" data-testid="post-video-progress"><Film className="mr-1 inline size-3.5 align-[-2px]" aria-hidden="true" />
      {share !== null ? `Laddar upp filmen … ${Math.round(share * 100)} %` : "Gör i ordning filmen …"}{notice ? ` ${notice}` : ""}</p> : null}
    <p className="text-xs text-muted-foreground">En mp4-fil med H.264 och AAC, stående 9:16 eller kvadratisk 1:1, 3 sekunder till 15 minuter. Stående filmer på högst 90 sekunder blir reels även på Facebook.</p>
    {error ? <p role="alert" className="text-xs text-destructive" data-testid="post-video-error">{error}</p> : null}
  </div>;
}
