"use client";

import { useEffect, useMemo, useState } from "react";
import { ClipboardList, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DownloadButton } from "@/components/ui/download-button";
import { Panel } from "@/features/kfid/ui";
import { api } from "@/features/kfid/api";
import { ListEmpty, ListGroup, ListSkeleton, NativeActions, NativePage, useNativeTopBar } from "@/components/native";
import { PageHeader } from "@/components/page-shell";
import { PLACE_KIND_LABELS, placeKindOf, placeName, placeTree } from "@/lib/workflow/customer-facility";
import { paperSheets, roundPaperPdfHref, type PaperModel } from "@/lib/workflow/round-paper";
import { useNativeMode } from "./use-detail-level";

/** The answer of `/api/form-schedules?paper=` (lib/kfid/rounds-server.ts loadRoundPaper). */
type Paper = {
  round: { id: string; title: string; customerName: string; facilityName: string; workOrder?: { id: string; title: string } | null; ruleText: string; assignedToName: string };
  formName: string; paper: PaperModel;
  places: { id: string; parentId: string | null; name: string; kind: string }[];
  company: { name: string; legal: string[] };
};

/**
 * Rondprotokoll på papper (0.92.0; a PDF since issue #12, 2026-12-01): from a round, sheets to tick by hand when the
 * service cannot be reached – the form's points with empty boxes, lines for value and comment, date and signature – as a PDF with
 * the same head and footer as the other protocols (lib/workflow/round-paper-pdf.ts). A round with points in the place tree gets
 * one sheet per chosen point (as the QR sheet chooses them); without points one sheet for the round. On a phone the PDF opens in
 * the phone's own viewer, where it is printed, saved or shared (printing the web page did not work there). Nothing is saved; the
 * results are entered in Workflow afterwards.
 */
export function RoundPaper({ roundId }: { roundId: string }) {
  const native = useNativeMode();
  const [data, setData] = useState<Paper | null>(null);
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [loadError, setError] = useState("");
  const error = roundId ? loadError : "Ingen rond är vald. Öppna ronden under Intervall › Driftronder.";
  useNativeTopBar(native ? { title: "Rondprotokoll på papper", back: { label: "Driftronder" } } : null);
  useEffect(() => {
    if (!roundId) return;
    void (async () => {
      try {
        const result = await api<Paper>(`/api/form-schedules?paper=${encodeURIComponent(roundId)}`);
        setData(result);
        // From the start only the round's own place (the top of its points); more are ticked by hand.
        setSelected((current) => current ?? new Set(result.places.filter((place) => !result.places.some((other) => other.id === place.parentId)).map((place) => place.id)));
      } catch (issue) { setError((issue as Error).message); }
    })();
  }, [roundId]);
  const rows = useMemo(() => data ? placeTree(data.places) : [], [data]);
  const sheets = data ? paperSheets(rows.map(({ place }) => place), selected ?? new Set()) : [];
  const chosenIds = sheets.flatMap((point) => point ? [point.id] : []);
  const toggle = (id: string, on: boolean) => setSelected((current) => { const next = new Set(current ?? []); if (on) next.add(id); else next.delete(id); return next; });
  const empty = data && !data.paper.rowCount ? "Formuläret har inga punkter att kryssa. Bladet får bara datum, anteckningar och signatur." : null;
  const openHref = data ? roundPaperPdfHref(roundId, chosenIds, true) : "";
  const downloadHref = data ? roundPaperPdfHref(roundId, chosenIds, false) : "";
  const sheetsLine = `${sheets.length} blad i PDF:en.`;
  // Öppna PDF shows the file in the browser's (or phone's) own viewer, which prints, saves and shares it; Ladda ner saves it.
  const openButton = data ? <Button asChild data-testid="round-paper-open"><a href={openHref} target="_blank" rel="noopener"><FileText />Öppna PDF</a></Button>
    : <Button type="button" disabled data-testid="round-paper-open"><FileText />Öppna PDF</Button>;
  const downloadButton = <DownloadButton href={data ? downloadHref : undefined} download disabled={!data} data-testid="round-paper-download">Ladda ner PDF</DownloadButton>;
  const pointRows = (className: string) => rows.map(({ place, depth }) => <label key={place.id} className={className} style={{ paddingLeft: `${(native ? 0.875 : 0) + depth * 1.1}rem` }}>
    <Checkbox checked={Boolean(selected?.has(place.id))} onCheckedChange={(value) => toggle(place.id, value === true)} aria-label={`Blad för ${placeName(place)}`} />
    <span className="min-w-0 flex-1 truncate">{placeName(place)}</span>
    <span className="shrink-0 text-xs text-muted-foreground">{PLACE_KIND_LABELS[placeKindOf(place)]}</span>
  </label>);
  const chosenCount = data ? data.places.filter((place) => selected?.has(place.id)).length : 0;
  const pointsLine = data?.places.length ? `${chosenCount} av ${data.places.length} punkter valda. Varje vald punkt får ett eget blad.` : "Ronden har inga punkter i platsträdet. Ett blad för hela ronden.";

  if (native) {
    if (error) return <NativePage testId="round-paper"><ListGroup><div role="alert"><ListEmpty>{error}</ListEmpty></div></ListGroup></NativePage>;
    if (!data) return <NativePage testId="round-paper"><ListSkeleton rows={3} label="Hämtar ronden…" /></NativePage>;
    return <NativePage testId="round-paper">
      {data.places.length ? <ListGroup title={data.round.title} footer={pointsLine} testId="round-paper-points">
        {pointRows("native-row flex items-center gap-3 text-[0.9375rem]")}
      </ListGroup> : <ListGroup title={data.round.title}><ListEmpty>{pointsLine}</ListEmpty></ListGroup>}
      <NativeActions footer={`${sheetsLine} Telefonen kan skriva ut, spara eller dela den.`}>{openButton}{downloadButton}</NativeActions>
      {empty ? <p className="px-4 text-sm text-muted-foreground">{empty}</p> : null}
    </NativePage>;
  }

  if (error) return <div className="space-y-6" data-testid="round-paper"><PageHeader title="Rondprotokoll på papper" /><Panel title="Protokollet kunde inte hämtas"><p role="alert" className="text-sm text-destructive">{error}</p></Panel></div>;
  return <div className="space-y-6" data-testid="round-paper">
    <PageHeader title="Rondprotokoll på papper" description={data ? `${data.round.title}. En PDF att skriva ut och fylla i för hand om tjänsten inte går att nå. För in resultatet i Workflow efteråt.` : "Hämtar ronden…"}
      actions={<>{downloadButton}{openButton}</>} />
    <Panel icon={ClipboardList} title="Punkter" description={data ? `${pointsLine} ${sheetsLine}` : "Hämtar punkter…"}>
      {data?.places.length ? <div className="grid gap-1">{pointRows("flex items-center gap-2 text-sm touch:min-h-11")}</div> : null}
      {empty ? <p className="text-sm text-muted-foreground">{empty}</p> : null}
    </Panel>
  </div>;
}
