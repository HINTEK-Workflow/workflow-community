"use client";

import { useRef, useState, type DragEvent } from "react";
import { dragHasFiles } from "@/lib/self-inspection/photo-files";
import { cn } from "@/lib/utils";

/**
 * Dra och släpp filer (#30, 2026-12-04; shared since 2026-12-07 for Bilder and Dokument on the machine page): one way to
 * take files dropped from the computer. The area is marked while a file is over it; a dragged text or link is ignored. A phone
 * has nothing to drag from, so the hint is only drawn where there is a mouse and the buttons beside it stay the way in.
 */
export function useFileDrop({ onDrop, closed = false }: {
  /** The dropped files, as they came; the caller checks types, sizes and how many it takes. */
  onDrop: (files: File[]) => void;
  /** Nothing can be added now (busy, full or no right): the cursor says so and a drop is not taken. */
  closed?: boolean;
}) {
  // Entering a child fires dragenter before the parent's dragleave: count, so the mark does not flicker.
  const depth = useRef(0);
  const [over, setOver] = useState(false);
  const dropProps = {
    onDragEnter: (event: DragEvent) => { if (!dragHasFiles(event.dataTransfer.types)) return; event.preventDefault(); depth.current += 1; setOver(true); },
    onDragOver: (event: DragEvent) => { if (!dragHasFiles(event.dataTransfer.types)) return; event.preventDefault(); event.dataTransfer.dropEffect = closed ? "none" : "copy"; },
    onDragLeave: (event: DragEvent) => { if (!dragHasFiles(event.dataTransfer.types)) return; depth.current = Math.max(0, depth.current - 1); if (!depth.current) setOver(false); },
    onDrop: (event: DragEvent) => {
      if (!dragHasFiles(event.dataTransfer.types)) return;
      event.preventDefault();
      depth.current = 0; setOver(false);
      onDrop(Array.from(event.dataTransfer.files));
    },
  };
  return { over, dropProps };
}

/** The drop area's frame: invisible at rest, dashed in the primary colour while files are over it (grey when it takes none). */
export function dropAreaClass(over: boolean, closed: boolean, className?: string) {
  return cn("rounded-lg border-2 border-dashed border-transparent transition-colors motion-reduce:transition-none", over && !closed && "border-primary bg-secondary/60", over && closed && "border-muted-foreground/40", className);
}

/** "eller dra bilder hit" beside the buttons, only where there is a mouse. */
export function DropHint({ over, what, testId }: { over: boolean; what: "bilder" | "filer"; testId?: string }) {
  return <span className="hidden text-xs text-muted-foreground [@media(pointer:fine)]:inline" data-testid={testId}>{over ? `Släpp ${what === "bilder" ? "bilderna" : "filerna"} här` : `eller dra ${what} hit`}</span>;
}
