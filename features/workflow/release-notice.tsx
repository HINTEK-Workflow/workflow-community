"use client";

import Link from "next/link";
import { Sparkles, X } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { builtAppVersion } from "@/lib/app-version";
import { cn } from "@/lib/utils";

// Only the notice: it is drawn on the app's first page. The texts themselves are in release-notes.tsx, loaded with Hjälp.

/** The version the notice is about: the running one, when the person has not seen its notes (every version has them: tests/release-notes.test.ts). */
export function unseenReleaseVersion(seen: string | undefined) {
  const current = builtAppVersion();
  return current && seen !== current ? current : null;
}

/** A quiet line at the top after an update (2026-10-06), shown once per person and version. `inRow`: in Översikt's row, without a box of its own. */
export function ReleaseNotice({ version, onSeen, inRow = false }: { version: string; onSeen: () => void; inRow?: boolean }) {
  return <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1", inRow ? "text-sm" : "notice mb-4")} role={inRow ? undefined : "status"} data-testid="release-notice">
    {inRow ? null : <Sparkles className="size-4 shrink-0 text-primary" aria-hidden="true" />}
    <span className="min-w-0 flex-1">Workflow är uppdaterat till version {version}.</span>
    <Link href="/?view=help#nytt" className="font-medium underline" onClick={onSeen}>Se vad som är nytt</Link>
    <IconButton label="Stäng" onClick={onSeen}><X /></IconButton>
  </div>;
}
