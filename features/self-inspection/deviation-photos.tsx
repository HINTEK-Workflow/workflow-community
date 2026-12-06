"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RemoveButton } from "@/components/ui/remove-button";
import { useConfirm } from "@/features/kfid/confirm";
import { DEVIATION_PHOTO_LIMIT, DEVIATION_PHOTO_PHASES, type DeviationView } from "@/lib/self-inspection/model";
import { acceptPhotos, dragHasFiles, PHOTO_TYPES } from "@/lib/self-inspection/photo-files";
import { cn } from "@/lib/utils";

/**
 * Bilder på avvikelser (2026-10-30): take or choose several photos when an entry is reported (Före) or marked done
 * (Efter), shown as miniatures that open larger – the same way as a work order's pictures (a private file behind the
 * session, opened in a tab of its own). Cloud only: the backend keeps the bytes (app/api/self-inspection/deviation-photos).
 */
export type DeviationPhotosApi = {
  upload: (deviationId: string, phase: "BEFORE" | "AFTER", file: File) => Promise<void>;
  remove: (photoId: string) => Promise<void>;
  href: (photoId: string) => string;
};

export function cloudDeviationPhotos(api: (url: string, init?: RequestInit) => Promise<unknown>): DeviationPhotosApi {
  return {
    upload: async (deviationId, phase, file) => {
      const form = new FormData();
      form.set("deviationId", deviationId);
      form.set("phase", phase);
      form.set("file", file);
      await api("/api/self-inspection/deviation-photos", { method: "POST", body: form });
    },
    remove: async (photoId) => { await api(`/api/self-inspection/deviation-photos/${encodeURIComponent(photoId)}`, { method: "DELETE" }); },
    // The demo keeps its photos in the browser's memory and hands out their address (features/demo/demo-backend.ts).
    href: (photoId) => (typeof window !== "undefined" && (window as typeof window & { __workflowDemoPhoto?: (id: string) => string }).__workflowDemoPhoto?.(photoId))
      || `/api/self-inspection/deviation-photos/${encodeURIComponent(photoId)}`,
  };
}

const ACCEPT = PHOTO_TYPES.join(",");

/**
 * Photos chosen before they are sent: Ta foto (the camera on a phone) and Välj bilder, with miniatures that can be removed.
 * Dra och släpp (#30, 2026-12-04): on a computer one or more pictures can be dragged from the computer and dropped on the
 * picker – every page that uses it gets it (Underhåll's Bilder, Avvikelser, Felanmälan). The area is marked while a file is over it,
 * and a file that is not a JPG, PNG or WebP, or is larger than 10 MB, is named under the buttons – the same checks as Välj bilder
 * and the servers. A phone works as before: Ta foto or Välj bilder.
 */
export function PhotoPicker({ files, onChange, disabled = false, label = "Bilder", cameraRef, limit = DEVIATION_PHOTO_LIMIT }: { files: File[]; onChange: (files: File[]) => void; disabled?: boolean; label?: string;
  /** A camera input of the caller's own (Rapportera tillbud opens the camera at once on a phone). */ cameraRef?: React.RefObject<HTMLInputElement | null>;
  /** The most pictures the page takes (Felanmälan has fewer than an entry's 20). */ limit?: number }) {
  const camera = useRef<HTMLInputElement>(null);
  const chooser = useRef<HTMLInputElement>(null);
  // Entering a child fires dragenter before the parent's dragleave: count, so the mark does not flicker.
  const depth = useRef(0);
  const [over, setOver] = useState(false);
  const [refused, setRefused] = useState("");
  const previews = useMemo(() => files.map((file) => ({ file, url: URL.createObjectURL(file) })), [files]);
  useEffect(() => () => { for (const item of previews) URL.revokeObjectURL(item.url); }, [previews]);
  const add = (list: FileList | File[] | null) => {
    const { accepted, refused: why } = acceptPhotos(Array.from(list ?? []), files.length, limit);
    setRefused(why);
    if (accepted.length) onChange([...files, ...accepted]);
  };
  const full = files.length >= limit;
  const closed = disabled || full;
  const drag = {
    onDragEnter: (event: React.DragEvent) => { if (!dragHasFiles(event.dataTransfer.types)) return; event.preventDefault(); depth.current += 1; setOver(true); },
    onDragOver: (event: React.DragEvent) => { if (!dragHasFiles(event.dataTransfer.types)) return; event.preventDefault(); event.dataTransfer.dropEffect = closed ? "none" : "copy"; },
    onDragLeave: (event: React.DragEvent) => { if (!dragHasFiles(event.dataTransfer.types)) return; depth.current = Math.max(0, depth.current - 1); if (!depth.current) setOver(false); },
    onDrop: (event: React.DragEvent) => {
      if (!dragHasFiles(event.dataTransfer.types)) return;
      event.preventDefault();
      depth.current = 0; setOver(false);
      if (disabled) return;
      if (full) { setRefused(`Högst ${limit} bilder. Ta bort en bild först.`); return; }
      add(Array.from(event.dataTransfer.files));
    },
  };
  return <div className={cn("-m-1.5 grid gap-2 rounded-lg border-2 border-dashed border-transparent p-1.5 transition-colors motion-reduce:transition-none", over && !closed && "border-primary bg-secondary/60", over && closed && "border-muted-foreground/40")}
    data-testid="deviation-photo-picker" data-drag-over={over ? "" : undefined} {...drag}>
    <span className="text-xs font-medium">{label}</span>
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" disabled={closed} onClick={() => (cameraRef?.current ?? camera.current)?.click()} data-testid="deviation-photo-camera"><Camera />Ta foto</Button>
      <Button type="button" variant="outline" size="sm" disabled={closed} onClick={() => chooser.current?.click()} data-testid="deviation-photo-choose"><ImagePlus />Välj bilder</Button>
      {/* Only where there is a mouse: a phone has nothing to drag from. */}
      {closed ? null : <span className="hidden text-xs text-muted-foreground [@media(pointer:fine)]:inline" data-testid="deviation-photo-drop-hint">{over ? "Släpp bilderna här" : "eller dra bilder hit"}</span>}
    </div>
    {refused ? <p role="alert" className="text-xs text-destructive" data-testid="deviation-photo-refused">{refused}</p> : null}
    <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-label="Ta foto" onChange={(event) => { add(event.target.files); event.target.value = ""; }} />
    <input ref={chooser} type="file" accept={ACCEPT} multiple className="sr-only" tabIndex={-1} aria-label="Välj bilder" onChange={(event) => { add(event.target.files); event.target.value = ""; }} />
    {previews.length ? <ul className="flex flex-wrap gap-2" data-testid="deviation-photo-previews">{previews.map((item, index) => <li key={item.url} className="relative">
      {/* eslint-disable-next-line @next/next/no-img-element -- a picture chosen on the device, not yet sent */}
      <img src={item.url} alt={item.file.name} className="size-20 rounded-md border object-cover" />
      <RemoveButton label={`Ta bort ${item.file.name}`} className="absolute -right-2 -top-2 bg-background" disabled={disabled} onClick={() => onChange(files.filter((_, at) => at !== index))} />
    </li>)}</ul> : null}
  </div>;
}

/**
 * The stored photos of an entry as miniatures, Före and Efter; a click opens the picture larger in a tab of its own.
 * A stored photo cannot be brought back, so Ta bort asks first (2026-12-01: it was removed at once, with no question and no Ångra).
 */
export function PhotoStrip({ photos, api, canRemove, onRemove, busy = false }: { photos: NonNullable<DeviationView["attachments"]>; api: DeviationPhotosApi;
  canRemove?: (photo: NonNullable<DeviationView["attachments"]>[number]) => boolean; onRemove?: (photoId: string) => void; busy?: boolean }) {
  const [confirm, confirmElement] = useConfirm();
  if (!photos.length) return null;
  const remove = async (photo: { id: string; filename: string }) => {
    if (await confirm({ title: "Ta bort fotot?", message: `”${photo.filename}” tas bort från avvikelsen. Det går inte att ångra.`, confirmLabel: "Ta bort", tone: "danger" })) onRemove?.(photo.id);
  };
  return <div className="mt-3 space-y-2" data-testid="deviation-photos">
    {confirmElement}
    {(["BEFORE", "AFTER"] as const).map((phase) => {
      const shown = photos.filter((photo) => photo.phase === phase);
      return shown.length ? <div key={phase}>
        <p className="text-xs text-muted-foreground">{DEVIATION_PHOTO_PHASES[phase]}</p>
        <ul className="mt-1 flex flex-wrap gap-2">{shown.map((photo) => <li key={photo.id} className="relative">
          <a href={api.href(photo.id)} target="_blank" rel="noreferrer" aria-label={`Visa ${photo.filename}`} className="block">
            {/* eslint-disable-next-line @next/next/no-img-element -- a private picture behind the session, not a static asset */}
            <img src={api.href(photo.id)} alt={photo.filename} loading="lazy" className="size-20 rounded-md border object-cover" />
          </a>
          {onRemove && canRemove?.(photo) ? <RemoveButton label={`Ta bort ${photo.filename}`} className="absolute -right-2 -top-2 bg-background" disabled={busy} onClick={() => void remove(photo)} /> : null}
        </li>)}</ul>
      </div> : null;
    })}
  </div>;
}
