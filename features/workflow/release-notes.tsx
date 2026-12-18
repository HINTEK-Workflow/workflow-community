"use client";

import { useState } from "react";
import Link from "next/link";
import { History, Sparkles } from "lucide-react";
import { ListSearch } from "@/components/list-search";
import { Button } from "@/components/ui/button";
import { HELP_ARCHIVE_KEY, helpHref } from "@/lib/help/help-address";
import { Panel } from "@/features/kfid/ui";
import { compareVersions, currentAppVersion, RELEASE_NOTES, type ReleaseNote } from "@/lib/release-notes";
import { searchReleaseNotes } from "@/lib/help/release-archive";
import { formatSwedishDate } from "@/lib/swedish-time";
import { describeAge, versionAge } from "@/lib/updates/version-check";

const noteDate = (note: ReleaseNote) => formatSwedishDate(`${note.date}T12:00:00Z`, { dateStyle: "long" });

function NoteBody({ note }: { note: ReleaseNote }) {
  return <>
    <p className="text-sm leading-6">{note.summary}</p>
    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6">{note.items.map((item) => <li key={item}>{item}</li>)}</ul>
  </>;
}

/** The versions up to the running one, newest first. */
function shippedNotes() {
  const current = currentAppVersion();
  return RELEASE_NOTES.filter((note) => compareVersions(note.version, current) <= 0);
}

/**
 * Nytt i version … (2026-10-06): under Hjälp, what the running version brings; the earlier ones are on their own page
 * (2026-12-14). The text comes from lib/release-notes.ts, the same source as the newsletter.
 * The page holds the address #nytt, so a link to it finds its place before this code has come.
 */
export function ReleaseNotesPanel() {
  const [latest, ...earlier] = shippedNotes();
  if (!latest) return null;
  return <Panel title={`Nytt i version ${latest.version}`} description={noteDate(latest)} icon={Sparkles}>
    <div data-testid="release-notes"><NoteBody note={latest} /></div>
    {earlier.length ? <Link href={helpHref(HELP_ARCHIVE_KEY)} className="mt-4 inline-flex min-h-[var(--control-h)] items-center text-sm font-medium text-primary underline-offset-4 hover:underline" data-testid="release-notes-earlier">Tidigare versioner</Link> : null}
  </Panel>;
}

const ARCHIVE_STEP = 20;
/** Tidigare versioner: every version before the running one, searched by its number, its day and its text. */
export function ReleaseNotesArchive() {
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(ARCHIVE_STEP);
  const [latest, ...earlier] = shippedNotes();
  if (!latest) return null;
  const found = searchReleaseNotes(earlier, query, noteDate);
  return <Panel title={`Versioner före ${latest.version}`} icon={History}>
    <div className="space-y-4" data-testid="release-archive">
      <div className="flex"><ListSearch label="Sök bland tidigare versioner" placeholder="Sök på version, datum eller innehåll" value={query} onChange={(value) => { setQuery(value); setShown(ARCHIVE_STEP); }} testId="release-archive-search" /></div>
      <p className="sr-only" role="status">{found.length === 1 ? "1 version" : `${found.length} versioner`}</p>
      {found.length ? <div className="divide-y">{found.slice(0, shown).map((note) => <section key={note.version} className="py-4 first:pt-0 last:pb-0" data-testid="release-archive-version">
        <h3 className="text-sm font-semibold">Version {note.version} <span className="font-normal text-muted-foreground">· {noteDate(note)}</span></h3>
        <div className="mt-1"><NoteBody note={note} /></div>
      </section>)}</div> : <p className="text-sm text-muted-foreground" data-testid="release-archive-empty">Ingen version matchar ”{query.trim()}”.</p>}
      {found.length > shown ? <Button type="button" variant="outline" onClick={() => setShown(shown + ARCHIVE_STEP)} data-testid="release-archive-more">Visa fler</Button> : null}
    </div>
  </Panel>;
}

/** Om Workflow says how old the running version is (K4.8, 2026-11-28): its own day in the release notes. */
export function RunningVersionAge() {
  const age = versionAge(currentAppVersion());
  if (!age) return null;
  return <span className="text-muted-foreground" data-testid="app-version-age"> · {age.days === 0 ? "släppt i dag"
    : `släppt ${formatSwedishDate(`${age.releasedOn}T12:00:00Z`, { dateStyle: "medium" })}, ${describeAge(age.days)}`}</span>;
}
