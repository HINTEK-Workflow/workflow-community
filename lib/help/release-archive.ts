import type { ReleaseNote } from "@/lib/release-notes";

/** Tidigare versioner's search: every word typed is in the version's number, its day as it is written, its summary or its points. */
export function searchReleaseNotes(notes: readonly ReleaseNote[], query: string, dateOf: (note: ReleaseNote) => string): ReleaseNote[] {
  const words = query.toLocaleLowerCase("sv").split(/\s+/).filter(Boolean);
  if (!words.length) return [...notes];
  return notes.filter((note) => {
    const text = [note.version, note.date, dateOf(note), note.summary, ...note.items].join(" ").toLocaleLowerCase("sv");
    return words.every((word) => text.includes(word));
  });
}
