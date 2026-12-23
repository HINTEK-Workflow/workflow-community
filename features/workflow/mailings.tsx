"use client";

import { useCallback, useState, type ReactNode } from "react";
import { Ban, CalendarClock, CircleCheck, ExternalLink, Eye, FilePen, Mail, Newspaper, Plus, Save, Send, SkipForward, Mails } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CardColumns } from "@/components/card-columns";
import { CheckField, Empty, Field, Panel, ShowMore } from "@/features/kfid/ui";
import { useEntryState } from "@/components/history-nav";
import { ListCard, ListCardGrid, ListFilterBar, useListPrefs } from "@/components/list-filter-bar";
import { listMarksHead, MarkBox, MarkedButton, markFirst } from "@/components/list-marks";
import { AreaIcon } from "@/components/area-icon";
import { listSearchMatches } from "@/lib/list-filter";
import { api } from "@/features/kfid/api";
import { DISCARD_QUESTION, useConfirm, type ConfirmOptions } from "@/features/kfid/confirm";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { formatSwedish, fromSwedishDateTimeInput, toSwedishDateTimeInput } from "@/lib/swedish-time";
import { describeNextDraft, WEEKDAYS } from "@/lib/mail/release-newsletter";
import { ChoiceCard } from "@/components/ui/choice-card";
import { useInstance } from "@/components/instance-provider";
import { MailingEditor } from "@/features/workflow/mailing-editor";
import { mailingProblems, starterMailing, type MailingDocument } from "@/lib/mail/mailing-document";
import { useLoadEffect } from "@/lib/use-load-effect";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";
import { PageHeader } from "@/components/page-shell";
import { DownloadButton } from "@/components/ui/download-button";

/** Mer › Webb och inlägg, where a post is also sent as a newsletter (its first tab, Inlägg). */
const WEB_POSTS_HREF = "/?view=company_posts";

type Audience = "NEWSLETTER" | "ADMINS";
type Row = { id: string; subject: string; audience: Audience; status: "SCHEDULED" | "QUEUED" | "SENT" | "DISMISSED"; createdAt: string; finishedAt: string | null; scheduledAt: string | null; releaseVersion: string | null; socialPostId?: string | null; webVersion: string; sent: number; pending: number; failed: number; skipped: number };
/** `available`: false in Community, which has no weekly letter of the release notes (2026-11-10). */
type Weekly = { available?: boolean; enabled: boolean; weekday: number; time: string; next: string | null };
/** What is new since the last veckobrev, as a newsletter that could be written. */
type ReleaseDraft = { subject: string; document: MailingDocument; version: string; versions: string[] };
/** A veckobrev draft that waits for the superadmin's approval (2026-10-07). */
type StoredDraft = { id: string; subject: string; releaseVersion: string | null; createdAt: string; document: MailingDocument };
type Data = { audiences: Record<Audience, number>; subscribers?: number; blockedReason: string | null; keptMonths: number; mailings: Row[]; drafts: StoredDraft[];
  release: { current: string; baseline: string | null; draft: ReleaseDraft | null }; weekly: Weekly };

const AUDIENCE: Record<Audience, { label: string; description: string }> = {
  NEWSLETTER: { label: "Nyhetsbrev", description: "Till dem som har sagt ja till nyheter. Varje utskick får en länk för att avböja." },
  ADMINS: { label: "Viktig information", description: "Till ägare och administratörer i alla aktiva företag. Bara om tjänsten, till exempel driftstopp eller ändrade villkor – aldrig marknadsföring." },
};

const NEXT_FORMAT: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" };
const DATE_TIME: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };
const WEEKDAY_OPTIONS = WEEKDAYS.map((_, index) => String(index));
const WEEKDAY_LABELS = Object.fromEntries(WEEKDAYS.map((day, index) => [String(index), day[0].toUpperCase() + day.slice(1)]));
const versionsText =(versions: string[]) => versions.length === 1 ? `version ${versions[0]}` : `versionerna ${versions.join(", ")}`;

/**
 * Utskick (2026-10-03): the superadmin writes a newsletter or important information, tries it on themselves and
 * sends it. A blank line starts a new paragraph; web addresses become links. The queue sends it within minutes.
 * Veckobrev (2026-10-07): the weekly newsletter is never sent by itself – a draft is made, the bell tells the superadmin,
 * who reads it here and approves it with "Godkänn och skicka". Since 2026-10-15 a part of Installation →
 * E-post och utskick, since C6 (2026-10-21) its own page under Webbplats och utskick (`embedded`): the page heading "Utskick" names it.
 * Nytt utskick is the page's main action (2026-11-15): always top right in the page header (`header` draws the page's
 * own heading with it), never only in the editor's row while a draft is open.
 */
export function Mailings({ notify, embedded = false, header }: {
  notify: (text: string, error?: boolean) => void; embedded?: boolean;
  /** The page's heading with the page's main actions (the workspace's heading when embedded). */
  header?: (actions: ReactNode) => ReactNode;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [audience, setAudience] = useState<Audience>("NEWSLETTER");
  const [start] = useState(() => ({ subject: "", document: starterMailing() }));
  const [subject, setSubject] = useState(start.subject);
  const [document, setDocument] = useState<MailingDocument>(start.document);
  // What the editor held when it was last emptied, opened or saved (2026-12-01): anything else is a change that a way out
  // (Nytt utskick, a link, Hem, Bakåt, a closed tab) asks about with the one question, "Kasta ändringarna?".
  const [baseline, setBaseline] = useState(() => JSON.stringify(start));
  const dirty = JSON.stringify({ subject, document }) !== baseline;
  const settle = (next: { subject: string; document: MailingDocument }) => setBaseline(JSON.stringify({ subject: next.subject, document: next.document }));
  const instance = useInstance();
  const [busy, setBusy] = useState<"" | "test" | "send" | "schedule" | "weekly" | "draft" | "make" | "approve">("");
  // Veckobrev (2026-10-06): the version notes a newsletter in the editor carries, and the time to send it.
  const [releaseVersion, setReleaseVersion] = useState<string | null>(null);
  // The stored draft that is open in the editor (2026-10-07), if any.
  const [draftId, setDraftId] = useState<string | null>(null);
  const [sendAt, setSendAt] = useState("");
  const [weekly, setWeekly] = useState<Weekly | null>(null);
  const [confirm, confirmElement] = useConfirm();
  useUnsavedGuard(dirty, confirm, undefined, { browserBack: true });
  const load = useCallback(async () => {
    try { const next = await api<Data>("/api/superadmin/mailings", { cache: "no-store" }); setData(next); setWeekly((current) => current ?? next.weekly); setError(""); }
    catch (cause) { setError((cause as Error).message); }
  }, []);
  useLoadEffect(load);

  const clearEditor = () => { const empty = starterMailing(); setSubject(""); setDocument(empty); settle({ subject: "", document: empty }); setReleaseVersion(null); setSendAt(""); setDraftId(null); };
  const post = (path: string, input: unknown) => api<Record<string, unknown>>(path, { method: "POST", body: JSON.stringify(input) });

  const run = async (action: "test" | "send" | "schedule") => {
    if (action === "send") {
      const count = data?.audiences[audience] ?? 0;
      if (!(await confirm({ title: "Skicka utskicket?", message: `”${subject}” skickas som ${AUDIENCE[audience].label.toLowerCase()} till ${count} mottagare. Det går inte att ångra.`, confirmLabel: "Skicka" }))) return;
    }
    setBusy(action);
    try {
      const result = await api<{ to?: string; recipients?: number; scheduledAt?: string }>("/api/superadmin/mailings", { method: "POST",
        body: JSON.stringify({ action, audience, subject, document, releaseVersion: audience === "NEWSLETTER" ? releaseVersion : null, scheduledAt: action === "schedule" ? sendAt : undefined }) });
      if (action === "test") notify(`Testmejlet är skickat till ${result.to}.`);
      else {
        notify(action === "schedule" && result.scheduledAt ? `Utskicket är schemalagt till ${formatSwedish(result.scheduledAt, DATE_TIME)}.` : `Utskicket köas till ${result.recipients} mottagare och skickas inom några minuter.`);
        clearEditor();
      }
      await load();
    } catch (cause) { notify((cause as Error).message, true); } finally { setBusy(""); }
  };

  // Nytt utskick empties the editor; what was written in a new one is asked about first (an open draft stays stored).
  const startNew = async () => {
    if (dirty && !(await confirm(DISCARD_QUESTION))) return;
    clearEditor();
  };
  const newMailing = <Button type="button" disabled={!data || Boolean(busy)} onClick={() => void startNew()} data-testid="mailing-new"><Plus />Nytt utskick</Button>;
  const top = header ? header(newMailing) : embedded ? null : <PageHeader title="Utskick" description="Nyhetsbrev och viktig information till användarna, via installationens e-postserver." actions={newMailing} />;
  // The page heading already says Utskick: no second one while the list loads.
  if (error) return <>{top}{embedded ? <p role="alert" className="text-sm text-destructive">{error}</p> : <Panel icon={Newspaper} title="Utskick"><p role="alert" className="text-sm text-destructive">{error}</p></Panel>}</>;
  if (!data) return <>{top}{embedded ? <p role="status" className="text-sm text-muted-foreground">Hämtar utskicken…</p> : <Panel icon={Newspaper} title="Utskick"><p className="text-sm text-muted-foreground">Hämtar…</p></Panel>}</>;
  const problems = mailingProblems(document);
  const draft = data.release.draft;
  const waiting = data.drafts;
  const fillDraft = async () => {
    if (!draft) return;
    if (subject.trim() && !(await confirm({ title: "Ersätta utkastet?", message: "Ämnet och blocken i det nya utskicket ersätts av veckobrevet.", confirmLabel: "Ersätt" }))) return;
    setAudience("NEWSLETTER"); setSubject(draft.subject); setDocument(draft.document); settle(draft); setReleaseVersion(draft.version); setDraftId(null);
    notify(`Veckobrevet är ifyllt med ${versionsText(draft.versions)}. Redigera det och skicka eller schemalägg.`);
  };
  const saveWeekly = async () => {
    if (!weekly) return;
    setBusy("weekly");
    try {
      const saved = await api<Weekly>("/api/superadmin/mailings/weekly", { method: "PUT", body: JSON.stringify({ enabled: weekly.enabled, weekday: weekly.weekday, time: weekly.time }) });
      setWeekly(saved);
      notify(saved.enabled && saved.next ? `Utkast görs automatiskt. Nästa tillfälle: ${formatSwedish(saved.next, NEXT_FORMAT)}.` : "Utkast görs inte längre automatiskt.");
      await load();
    } catch (cause) { notify((cause as Error).message, true); } finally { setBusy(""); }
  };
  const makeDraft = async () => {
    setBusy("make");
    try { await post("/api/superadmin/mailings/draft", { action: "make" }); notify("Utkastet är gjort. Läs det under Utkast som väntar på godkännande."); await load(); }
    catch (cause) { notify((cause as Error).message, true); } finally { setBusy(""); }
  };
  // "Läs och redigera": the draft opens in the editor below, where it can be changed, tried on yourself and approved.
  const openDraft = async (item: StoredDraft) => {
    if (draftId !== item.id && dirty && !(await confirm({ title: "Ersätta det du skriver?", message: "Ämnet och blocken i det nya utskicket ersätts av utkastet.", confirmLabel: "Ersätt" }))) return;
    setAudience("NEWSLETTER"); setSubject(item.subject); setDocument(item.document); settle(item); setReleaseVersion(item.releaseVersion); setDraftId(item.id);
    notify("Utkastet är öppet i redigeraren. Inget skickas förrän du godkänner det.");
  };
  const saveAsDraft = async () => {
    setBusy("draft");
    const saving = { subject, document };
    try {
      if (draftId) { await post("/api/superadmin/mailings/draft", { action: "save", id: draftId, subject, document }); notify("Utkastet är sparat."); }
      else { const created = await post("/api/superadmin/mailings/draft", { action: "create", subject, document, releaseVersion }); setDraftId(String(created.id)); notify("Utkastet är sparat. Det väntar på ditt godkännande."); }
      settle(saving);
      await load();
    } catch (cause) { notify((cause as Error).message, true); } finally { setBusy(""); }
  };
  // Godkänn och skicka: always asks first, and is the only way a veckobrev draft is sent. `edited` carries what is open in the editor.
  const approve = async (item: { id: string; subject: string }, edited?: { subject: string; document: MailingDocument }, at?: string) => {
    const name = edited?.subject ?? item.subject;
    const atDate = at ? fromSwedishDateTimeInput(at) : null;
    if (!(await confirm({ title: atDate ? "Godkänna och schemalägga veckobrevet?" : "Godkänna och skicka veckobrevet?",
      message: atDate ? `”${name}” godkänns och skickas ${formatSwedish(atDate, DATE_TIME)} (svensk tid) till dem som har sagt ja till nyheter då. Det går inte att ångra.`
        : `”${name}” godkänns och skickas till ${data.audiences.NEWSLETTER} mottagare som har sagt ja till nyheter. Det går inte att ångra.`,
      confirmLabel: atDate ? "Godkänn och schemalägg" : "Godkänn och skicka" }))) return;
    setBusy("approve");
    try {
      const result = await post("/api/superadmin/mailings/draft", { action: "approve", id: item.id, ...(edited ?? {}), scheduledAt: at || undefined });
      notify(at && result.scheduledAt ? `Veckobrevet är godkänt och schemalagt till ${formatSwedish(String(result.scheduledAt), DATE_TIME)}.` : `Veckobrevet är godkänt och köas till ${String(result.recipients)} mottagare. Det skickas inom några minuter.`);
      if (draftId === item.id) clearEditor();
      await load();
    } catch (cause) { notify((cause as Error).message, true); } finally { setBusy(""); }
  };
  const dismiss = async (item: StoredDraft) => {
    if (!(await confirm({ title: "Hoppa över veckobrevet?", message: `”${item.subject}” skickas inte${item.releaseVersion ? ` och versionsnyheterna till och med version ${item.releaseVersion} tas inte med i något veckobrev` : ""}.`, confirmLabel: "Hoppa över", cancelLabel: "Behåll", tone: "danger" }))) return;
    setBusy("approve");
    try { await post("/api/superadmin/mailings/draft", { action: "dismiss", id: item.id }); notify("Utkastet är överhoppat."); if (draftId === item.id) clearEditor(); await load(); }
    catch (cause) { notify((cause as Error).message, true); } finally { setBusy(""); }
  };
  const minimumTime = toSwedishDateTimeInput(new Date().getTime() + 5 * 60_000);
  const ready = subject.trim().length >= 3 && !problems.length;
  const editorTitle = draftId ? `Utkast: ${waiting.find((item) => item.id === draftId)?.subject ?? subject}` : "Nytt utskick";
  const statusText = (item: Row) => item.status === "SCHEDULED" ? `Schemalagt till ${item.scheduledAt ? formatSwedish(item.scheduledAt, DATE_TIME) : "–"}`
    : item.status === "DISMISSED" ? "Överhoppat – skickades inte"
      : `${item.status === "SENT" ? "Klart" : "Skickas"} · ${item.sent} skickade${item.pending ? ` · ${item.pending} i kö` : ""}${item.failed ? ` · ${item.failed} misslyckades` : ""}${item.skipped ? ` · ${item.skipped} hoppades över` : ""}`;
  return <div className="space-y-6">
    {confirmElement}
    {top}
    {/* Embedded, the e-mail settings right above already say why nothing is sent. */}
    {data.blockedReason && !embedded ? <div className="notice" role="status"><p>{data.blockedReason}</p></div> : null}
    {/* Utskick och Inlägg (2026-11-20): two places, and the way between them is seen from both sides. */}
    <p className="text-sm text-muted-foreground" data-testid="mailings-posts-hint">Inlägg som också skickas som nyhetsbrev gör du under <a href={WEB_POSTS_HREF} className="font-medium text-primary hover:underline">Mer › Webb och inlägg</a>.</p>
    {waiting.length ? <Panel title={data.weekly.available === false ? "Utkast väntar på godkännande" : "Veckobrev väntar på godkännande"} description={data.weekly.available === false ? "Ett utkast skickas aldrig av sig självt. Läs det, ändra vid behov och godkänn det – först då skickas det." : "Veckobrevet skickas aldrig av sig självt. Läs utkastet, ändra vid behov och godkänn det – först då skickas det."}
      icon={Newspaper}>
      <ul className="divide-y rounded-lg border text-sm" data-testid="draft-list">
        {waiting.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3" data-testid="draft-row">
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{item.subject}</span>
            <span className="block text-xs text-muted-foreground">Utkast gjort {formatSwedish(item.createdAt, DATE_TIME)}{item.releaseVersion ? ` · versionsnyheterna till och med version ${item.releaseVersion}` : ""} · {data.audiences.NEWSLETTER} mottagare</span>
          </span>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={Boolean(busy)} onClick={() => void openDraft(item)}><Eye />Läs och redigera</Button>
            <Button type="button" disabled={Boolean(busy) || !data.audiences.NEWSLETTER} onClick={() => void approve(item)}><CircleCheck />Godkänn och skicka</Button>
            <Button type="button" variant="ghost" disabled={Boolean(busy)} onClick={() => void dismiss(item)}><SkipForward />Hoppa över</Button>
          </div>
        </li>)}
      </ul>
      {!data.audiences.NEWSLETTER ? <p className="mt-3 text-xs text-muted-foreground">Ingen har sagt ja till nyheter ännu, så det finns ingen att skicka till.</p> : null}
    </Panel> : null}
    <Panel title={editorTitle} icon={Mail}>
      {data.weekly.available === false ? null : <div className="mb-4 flex flex-wrap items-center gap-3" data-testid="release-draft">
        <Button type="button" variant="outline" disabled={!draft} onClick={() => void fillDraft()}><Newspaper />Skapa veckobrev från versionsnyheterna</Button>
        <span className="text-xs text-muted-foreground">{draft
          ? `Nytt sedan förra veckobrevet: ${draft.versions.map((version) => `version ${version}`).join(", ")}.`
          : waiting.length ? "Ett veckobrev väntar redan på godkännande, se ovan."
            : `Inga nya versionsnyheter sedan förra veckobrevet (version ${data.release.baseline ?? data.release.current}).`}</span>
      </div>}
      <fieldset className="grid gap-3 sm:grid-cols-2" data-testid="mailing-audience">
        <legend className="sr-only">Mottagare</legend>
        {(Object.keys(AUDIENCE) as Audience[]).map((key) => <ChoiceCard key={key} name="mailing-audience" value={key} checked={audience === key} onChange={() => setAudience(key)} disabled={Boolean(draftId) && key !== "NEWSLETTER"}
          title={AUDIENCE[key].label} badge={`${data.audiences[key]} mottagare`} description={AUDIENCE[key].description} />)}
      </fieldset>
      <label className="mt-4 grid gap-1.5 text-xs font-medium text-muted-foreground">Ämne<Input value={subject} maxLength={150} onChange={(event) => setSubject(event.target.value)} /></label>
      {releaseVersion && audience === "NEWSLETTER" ? <p className="mt-2 text-xs text-muted-foreground" data-testid="release-version">Veckobrev med versionsnyheterna till och med version {releaseVersion}. Nästa veckobrev börjar efter den.</p> : null}
      <div className="mt-4"><MailingEditor document={document} onChange={setDocument} name={instance.name} newsletter={audience === "NEWSLETTER"} notify={notify} /></div>
      {problems.length ? <p className="mt-3 text-xs text-muted-foreground" data-testid="mailing-problems">Innan det kan skickas: {problems.join(" ")}</p> : null}
      <div className="mt-4 flex flex-wrap gap-3" data-testid="mailing-actions">
        <Button type="button" variant="outline" disabled={!ready || Boolean(busy) || Boolean(data.blockedReason)} onClick={() => void run("test")} busy={busy === "test"} busyLabel="Skickar…"><Mail />Skicka test till mig</Button>
        {draftId ? <>
          <Button type="button" variant="outline" disabled={subject.trim().length < 3 || Boolean(busy)} onClick={() => void saveAsDraft()} busy={busy === "draft"} busyLabel="Sparar…"><Save />Spara utkast</Button>
          <Button type="button" disabled={!ready || Boolean(busy) || !data.audiences.NEWSLETTER} onClick={() => void approve({ id: draftId, subject }, { subject, document })} busy={busy === "approve"} busyLabel="Köar…"><CircleCheck />Godkänn och skicka</Button>
        </> : <>
          <Button type="button" disabled={!ready || Boolean(busy) || !data.audiences[audience]} onClick={() => void run("send")} busy={busy === "send"} busyLabel="Köar…"><Send />Skicka</Button>
          {audience === "NEWSLETTER" ? <Button type="button" variant="outline" disabled={subject.trim().length < 3 || Boolean(busy)} onClick={() => void saveAsDraft()} busy={busy === "draft"} busyLabel="Sparar…"><FilePen />Spara som utkast</Button> : null}
        </>}
      </div>
      {/* Schemalägg (2026-10-06): the day and time in Swedish time; the recipients are those of that moment. */}
      {/* 2026-10-09: the label above the field (it ended up in front of a narrow field), the field as wide as the
          other settings fields and the button beside it at the field's height, under it on a phone. */}
      <div className="mt-4 grid items-end gap-3 border-t pt-4 sm:grid-cols-2" data-testid="mailing-schedule">
        <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">Skicka vid (svensk tid)
          <Input type="datetime-local" value={sendAt} min={minimumTime} onChange={(event) => setSendAt(event.target.value)} />
        </label>
        <Button type="button" variant="outline" className="justify-self-start" disabled={!ready || Boolean(busy) || !sendAt} onClick={() => void (draftId ? approve({ id: draftId, subject }, { subject, document }, sendAt) : run("schedule"))}><CalendarClock />{draftId ? "Godkänn och schemalägg" : busy === "schedule" ? "Schemalägger…" : "Schemalägg"}</Button>
      </div>
    </Panel>
    <CardColumns left={<>
    {data.weekly.available === false ? null : <Panel title="Veckobrev" description="Nyhetsbrev med versionsnyheterna sedan förra veckobrevet, till dem som sagt ja till nyheter. Det skickas aldrig av sig självt: när en ny version finns får du ett utkast och en notis i klockan, och godkänner själv."
      icon={Newspaper}>
      {/* 2026-10-09: the tick box on its own row, the two fields with their labels above, the status under them and
          the buttons in a row of their own – no text in front of a field. */}
      <div className="space-y-4" data-testid="weekly-newsletter">
        {weekly ? <>
          <CheckField id="weekly-enabled" label="Gör ett utkast automatiskt" checked={weekly.enabled} onChange={(enabled) => setWeekly({ ...weekly, enabled })} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="weekly-weekday" label="Veckodag" value={String(weekly.weekday)} options={WEEKDAY_OPTIONS} optionLabels={WEEKDAY_LABELS}
              onChange={(value) => setWeekly({ ...weekly, weekday: Number(value) })} />
            <Field id="weekly-time" type="time" label="Tid (svensk tid)" value={weekly.time} onChange={(time) => setWeekly({ ...weekly, time })} />
          </div>
        </> : null}
        <p className="text-xs text-muted-foreground" data-testid="weekly-status">{data.weekly.enabled && data.weekly.next
          ? describeNextDraft(formatSwedish(data.weekly.next, NEXT_FORMAT), draft && !waiting.length ? draft.versions : null)
          : "Av. Inget utkast görs av sig självt. Du kan ändå skapa ett veckobrev med knappen under Nytt utskick, eller ett utkast med Skapa utkast nu."}</p>
        {weekly ? <div className="flex flex-wrap gap-3">
          <Button type="button" variant="outline" disabled={Boolean(busy) || !/^\d{2}:\d{2}$/.test(weekly.time)} onClick={() => void saveWeekly()} busy={busy === "weekly"} busyLabel="Sparar…"><Save />Spara</Button>
          <Button type="button" variant="outline" disabled={Boolean(busy) || !draft || waiting.length > 0} title={waiting.length ? "Ett utkast väntar redan på godkännande." : !draft ? "Inga nya versionsnyheter." : undefined} onClick={() => void makeDraft()} busy={busy === "make"} busyLabel="Gör utkast…"><FilePen />Skapa utkast nu</Button>
        </div> : null}
      </div>
    </Panel>}
    </>} right={<>
    <Panel icon={Mails} title="Listan över nyhetsbrev" description="De som har sagt ja till e-post om ändringar och förbättringar, när kontot skapades eller under Mina inställningar.">
      <div className="flex flex-wrap items-center gap-3 text-sm" data-testid="newsletter-recipients">
        <span>{data.audiences.NEWSLETTER === 1 ? "1 mottagare" : `${data.audiences.NEWSLETTER} mottagare`}</span>
        {data.subscribers !== undefined ? <span className="text-xs text-muted-foreground" data-testid="newsletter-subscribers">Bekräftade prenumeranter från webbplatsen: {data.subscribers}</span> : null}
        <DownloadButton size="sm" href="/api/newsletter?format=csv" download>Ladda ner listan (CSV)</DownloadButton>
      </div>
    </Panel>
    </>} />
    <MailingHistory rows={data.mailings} keptMonths={data.keptMonths} statusText={statusText} confirm={confirm} onChanged={load} />
  </div>;
}

/** The history's status chips (2026-12-16: Installation's lists as Arbetsordrar's): waiting, sent, and every one last. */
const HISTORY_FILTERS = ["waiting", "sent", "all"] as const;
type HistoryFilter = (typeof HISTORY_FILTERS)[number];
const HISTORY_FILTER_LABEL: Record<HistoryFilter, string> = { waiting: "Schemalagda", sent: "Skickade", all: "Alla" };
const inFilter = (item: Row, filter: HistoryFilter) => filter === "all" || (filter === "sent" ? item.status === "SENT" : item.status === "SCHEDULED" || item.status === "QUEUED");
const HISTORY_SORTS = ["newest", "oldest", "subject"] as const;
type HistorySort = (typeof HISTORY_SORTS)[number];
const HISTORY_SORT_OPTIONS: readonly { value: HistorySort; label: string }[] = [{ value: "newest", label: "Nyast först" }, { value: "oldest", label: "Äldst först" }, { value: "subject", label: "Ämne A–Ö" }];
const historySorter: Record<HistorySort, (a: Row, b: Row) => number> = {
  newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
  oldest: (a, b) => a.createdAt.localeCompare(b.createdAt),
  subject: (a, b) => a.subject.localeCompare(b.subject, "sv-SE"),
};

/**
 * Schemalagda och skickade: a list in a card like the lists in Inställningar (2026-12-14/15) – it folds, has the lists'
 * filter row (status, search, sort, Rader | Kort; 2026-12-16) and says "Visar N av M". A row has nothing more to show than
 * itself, so there is no preview beside it.
 */
function MailingHistory({ rows, keptMonths, statusText, confirm, onChanged }: { rows: readonly Row[]; keptMonths: number; statusText: (item: Row) => string; confirm: (next: ConfirmOptions) => Promise<boolean>; onChanged: () => Promise<unknown> }) {
  const [query, setQuery] = useEntryState("mailings-history.q", "");
  const [filter, setFilter] = useEntryState<HistoryFilter>("mailings-history.filter", "all");
  const prefs = useListPrefs("mailings_history", "", { sorts: HISTORY_SORTS });
  const counts = Object.fromEntries(HISTORY_FILTERS.map((value) => [value, rows.filter((item) => inFilter(item, value)).length])) as Record<HistoryFilter, number>;
  const shown = rows.filter((item) => inFilter(item, filter) && listSearchMatches(query, [item.subject, AUDIENCE[item.audience].label, item.releaseVersion])).sort(historySorter[prefs.sort]);
  // One on its way out (QUEUED) or skipped (DISMISSED) has no box: nothing can be done with it.
  const list = useListMarks({ items: shown, idOf: (item) => item.id, nameOf: (item) => item.subject, can: (item) => item.status === "SCHEDULED" || item.status === "SENT" });
  const { marked } = list;
  const scheduled = marked.filter((item) => item.status === "SCHEDULED").length;
  const names = markedNames(marked.map((item) => item.subject));
  const removal = { confirm, noun: ["utskick", "utskick"] as [string, string], gender: "ett" as const, after: onChanged,
    work: (ids: string[]) => removeEach(ids, (id) => api(`/api/superadmin/mailings?id=${encodeURIComponent(id)}`, { method: "DELETE" })) };
  const cancelMarked = () => list.run({ ...removal, done: ["avbrutet", "avbrutna"],
    question: marked.length === 1 ? { title: "Avbryta utskicket?", message: `”${marked[0]!.subject}” skickas inte och tas bort.`, confirmLabel: "Avbryt utskicket", cancelLabel: "Behåll", tone: "danger" }
      : { title: `Avbryta ${marked.length} utskick?`, message: "De skickas inte och tas bort.", list: names, confirmLabel: "Avbryt utskicken", cancelLabel: "Behåll", tone: "danger" } });
  const removeMarked = () => list.run({ ...removal,
    question: marked.length === 1 ? { title: "Ta bort utskicket?", message: `”${marked[0]!.subject}” och dess mottagarlista tas bort ur historiken. E-post som redan har skickats påverkas inte.`, confirmLabel: "Ta bort", tone: "danger" }
      : { title: `Ta bort ${marked.length} utskick?`, message: "Utskicken och deras mottagarlistor tas bort ur historiken. E-post som redan har skickats påverkas inte.", list: names, confirmLabel: "Ta bort", tone: "danger" } });
  const marksHead = (cards: boolean) => listMarksHead({ marks: list.marks, testId: "mailing-history", cards, actions: <>
    <MarkedButton icon={Ban} reason={!marked.length ? markFirst("utskick") : scheduled < marked.length ? "Bara schemalagda utskick går att avbryta." : null} busy={list.busy} onClick={() => void cancelMarked()} testId="mailing-history-cancel-marked">Avbryt utskick</MarkedButton>
    <MarkedButton danger reason={!marked.length ? markFirst("utskick") : scheduled ? "Ett schemalagt utskick tas bort med Avbryt utskick." : null} busy={list.busy} onClick={() => void removeMarked()} testId="mailing-history-remove-marked">Ta bort</MarkedButton>
  </> });
  // Även som nyhetsbrev (2026-11-12): the post it was made from, under Inlägg.
  const postLink = (item: Row) => item.socialPostId ? <a href={`/?view=company_posts&post=${encodeURIComponent(item.socialPostId)}`} className="text-xs font-medium text-primary hover:underline" data-testid="mailing-post-link">Från inlägg</a> : null;
  return <Panel icon={Send} title="Schemalagda och skickade" collapsible foldKey="mailings-history" count={rows.length} description={`De tjugo senaste utskicken. Ett utskick och dess mottagarlista tas bort av sig självt efter ${keptMonths} månader.`}>
      {rows.length ? <ListFilterBar testId="mailing-history-filter" label="Sök bland utskicken" className="mb-3"
        chips={{ label: "Status", value: filter, onChange: setFilter, testId: "mailing-history-status", chips: HISTORY_FILTERS.map((value) => ({ value, label: HISTORY_FILTER_LABEL[value], count: counts[value] })) }}
        search={{ label: "Sök utskick", placeholder: "Sök ämne eller mottagare", value: query, onChange: setQuery, testId: "mailing-history-search" }}
        sort={{ value: prefs.sort, options: HISTORY_SORT_OPTIONS, onChange: prefs.setSort }}
        view={{ value: prefs.view, onChange: prefs.setView }} /> : null}
      {!rows.length ? <Empty title="Inga utskick ännu" description="Det du skickar visas här med hur många som fick det." />
        : !shown.length ? <div className="notice">Inget matchar urvalet. Ändra filter eller sökning.</div>
        : prefs.view === "cards" ? <ListCardGrid testId="mailing-history-cards" marks={marksHead(true)}>{shown.map((item) => <ListCard key={item.id} testId="mailing-history-card"
            mark={<MarkBox card marks={list.marks} id={item.id} name={item.subject} />} action="Visa i webbläsaren" onOpen={item.status === "DISMISSED" ? undefined : () => window.open(item.webVersion, "_blank", "noopener,noreferrer")}
            icon={<AreaIcon area="admin" icon={Mail} />} title={item.subject} subtitle={`${AUDIENCE[item.audience].label} · ${formatSwedish(item.createdAt, DATE_TIME)}`}
            facts={[{ icon: Send, label: "Status", value: <span data-testid="mailing-counts">{statusText(item)}{item.releaseVersion ? ` · version ${item.releaseVersion}` : ""}</span> }]}
            footer={postLink(item)} />)}</ListCardGrid>
        : <div className="rounded-lg border text-sm">{marksHead(false)}<ul className="divide-y" data-testid="mailing-history" data-list-body="">
        {shown.map((item) => <li key={item.id} className="flex items-center pr-3">
          {list.marks.ids.includes(item.id) ? <MarkBox marks={list.marks} id={item.id} name={item.subject} /> : <span className={list.marks.ids.length ? "w-11 shrink-0" : "w-2"} aria-hidden="true" />}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 pb-1 pl-1 sm:pb-0">
          {item.status === "DISMISSED" ? <span className="flex min-h-11 min-w-0 flex-1 basis-56 items-center font-medium">{item.subject}</span>
            : <a href={item.webVersion} target="_blank" rel="noopener noreferrer" aria-label={`Visa ${item.subject} i webbläsaren`} title="Visa i webbläsaren" className="flex min-h-11 min-w-0 flex-1 basis-56 items-center gap-1.5 font-medium hover:text-primary">{item.subject}<ExternalLink className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" /></a>}
          <span className="text-xs text-muted-foreground">{AUDIENCE[item.audience].label} · {formatSwedish(item.createdAt, DATE_TIME)}</span>
          <span className="text-xs" data-testid="mailing-counts">{statusText(item)}{item.releaseVersion ? ` · version ${item.releaseVersion}` : ""}</span>
          {postLink(item)}
          </div>
        </li>)}
      </ul></div>}
      {rows.length ? <ShowMore always shown={shown.length} total={rows.length} hasMore={false} noun="utskick" testId="mailing-history-more" /> : null}
    </Panel>;
}
