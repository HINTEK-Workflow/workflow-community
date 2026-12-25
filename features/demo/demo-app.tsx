"use client";

import { Fragment, useEffect, useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Home, Info, Volume2, X } from "lucide-react";
import { DISCARD_QUESTION, useConfirm } from "@/features/kfid/confirm";
import type { TemplateSlug } from "@/lib/workflow/template-bank-list";
import { demoFormsChanged } from "./demo-forms";
import { ListGroup, ListRow, NativeActions, NativePage } from "@/components/native";
import { AppShell, type View } from "@/components/app-shell";
import { WorkspaceActionsProvider } from "@/components/workspace-actions";
import { Button } from "@/components/ui/button";
import { Workspace } from "@/features/kfid/workspace";
import { PageMissing, Panel } from "@/features/kfid/ui";
import { PageHeader } from "@/components/page-shell";
import { nativeHidesView } from "@/lib/workflow/native-mode";
import { VIEW_LABEL } from "@/lib/workflow/navigation";
import { DEMO_REPORTS_UNAVAILABLE, demoCurrentUser, demoDatabase, demoDisabledModules, installDemoBackend, onDemoUserChange, sendDemoEvent, setDemoReporting, setDemoUser } from "./demo-backend";
import { demoDeviceKey, demoTimeKey, demoViewKey } from "@/lib/analytics/catalog";
import { announce } from "@/lib/workflow/toast";
import { useDetailLevel, useNativeMode } from "@/features/workflow/use-detail-level";
import { DEMO_ADMIN_ID, DEMO_COMPANY, type DemoUserId } from "./demo-data";
import { IconButton } from "@/components/ui/icon-button";
import { DEMO_PAGE_HREF, demoTemplateExitHref, demoTemplateOf } from "@/lib/demo";
import { installDemoMachineHub } from "./machine/hub";
import { DemoPage } from "./demo-page";
import { useTourVoice } from "./tour-voice";
import { cn } from "@/lib/utils";
import { closeDemoIntro, DemoIntro, type DemoIntroChoice } from "./demo-intro";
import { useTaskNotificationFeed } from "@/features/workflow/task-notifications";
import { enabledModules } from "@/lib/workflow/modules";
import { effectiveWorkProfile, readWorkProfile } from "@/lib/workflow/work-profile";

export const DEMO_EXIT_HREF = "/demo?exit=1";

/** The profile the demo's person has, in the form the shell gets on a real page (app/page.tsx). The rights are the demo user's own, unchanged. */
function demoWorkProfile(permissions: unknown) {
  const admin = { profile: readWorkProfile(permissions), view: null };
  return { admin, effective: effectiveWorkProfile(admin, null) };
}

export type TourStep = { view: View; href: string; title: string; text: string; /** What a phone shows instead, where the page works otherwise there; it has no reading. */ phoneText?: string; asAdmin?: boolean };
// Guided tour (2026-09-26): Översikt, Uppgifter, a project, Planering's Kalender, Tid and the company page (names as the menu, 2026-10-23).
// Short texts (2026-11-30: "Guiden tar för stor plats framför allt i mobil"): two short sentences per step. Each text is also
// read aloud by "Läs upp" (tour-voice.ts); a changed text needs its sound made again (public/demo-tour, Filmer\rundtur-rost).
export const DEMO_TOUR: TourStep[] = [
  { view: "stats", href: "/?view=stats", title: "Översikt", text: "På Översikt ser du hur veckan går. Under nyckeltalen står det som är mest bråttom." },
  { view: "tasks", href: "/?view=tasks", title: "Uppgifter", text: "Här ser var och en sitt eget arbete. Öppna en uppgift för att dokumentera, ta tid och signera." },
  { view: "project", href: "/?view=project&projectId=demo-project-laddplatser", title: "Projekt", text: "Projektet håller ihop kund, anläggning, uppgifter, planering och tid. Här ser du direkt vad som ligger efter." },
  { view: "planning", href: "/?view=planning", title: "Planering", text: "Kalendern visar teamets vecka, med en färg per person. Dra en aktivitet till en annan dag för att flytta den.", phoneText: "Här ser du teamets vecka, dag för dag. Öppna en bokning för att se vem som gör den och när." },
  { view: "time", href: "/?view=time", title: "Tid", text: "Tiden registreras direkt, eller med start och paus i uppgiften. Min vecka jämför tiden med veckomålet." },
  { view: "customers", href: "/?view=customers&customerId=demo-customer-fasform", title: "Kundkort", text: "Kundkortet samlar kundens projekt, uppgifter, anläggningar och kontakter på ett ställe." },
  { view: "administration", href: "/?view=administration", title: "Användare", text: "Här styr administratören vilka som finns och vad de får göra. Rundturen är klar, nu kan du klicka runt själv.", asAdmin: true },
];
const tour = DEMO_TOUR;

// One thing at a time (2026-10-07: the demo opened with four layers at once): the tour only when the visitor starts it from
// Rundtur on the Demo page.
const store = { step: null as number | null, listeners: new Set<() => void>() };
const setTourStep = (step: number | null) => {
  store.step = step;
  store.listeners.forEach((listener) => listener());
};
const subscribeTour = (listener: () => void) => { store.listeners.add(listener); return () => { store.listeners.delete(listener); }; };
const useTourStep = () => useSyncExternalStore(subscribeTour, () => store.step, () => null);
const useDemoModulesOff = () => useSyncExternalStore(onDemoUserChange, demoDisabledModules, () => undefined);
const useDemoUser = () => useSyncExternalStore(onDemoUserChange, () => demoCurrentUser().id, () => DEMO_ADMIN_ID);

// Approximate time in the demo (Beteendeanalys, 2026-11-04): one of four buckets, sent once when the visit ends. The clock is a
// number in memory for this page load only; nothing is stored and the exact time is never sent.
const visit = { startedAt: typeof performance === "undefined" ? 0 : performance.now(), reported: false, device: false };
// The screen's group (2026-11-16), once per page load: only phone, tablet or computer, never the size itself.
function reportDevice() {
  if (visit.device) return;
  visit.device = true;
  // Inside the app column's frame the screen is the whole window's.
  let width = window.innerWidth;
  try { width = window.top?.innerWidth ?? width; } catch { /* Another origin: the frame's own width. */ }
  sendDemoEvent(demoDeviceKey(width));
}
function reportTime() {
  if (visit.reported) return;
  visit.reported = true;
  sendDemoEvent(demoTimeKey((performance.now() - visit.startedAt) / 1000));
}

/** What the visitor can do after the demo (granskningen 2026-12-23: the demo ended without a way on). */
export type DemoNext = "account" | "newsletter";
const NEXT_TEXT: Record<DemoNext, { label: string; to: string }> = { account: { label: "Skapa konto", to: "konto" }, newsletter: { label: "Säg till när Cloud öppnar", to: "nyhetsbrev" } };

function leaveDemo(href: string) {
  sendDemoEvent("flow_exit");
  reportTime();
  // A full navigation lets the route clear the demo cookie and drops the in-memory demo data. Inside the app column's
  // frame (plan 1P) the whole window leaves, not only the frame.
  (window.parent !== window ? window.parent : window).location.assign(href);
}
const exitDemo = (to = "") => leaveDemo(`${DEMO_EXIT_HREF}${to ? `&to=${to}` : ""}`);

/**
 * Over a template from Mallar (2026-12-24: "tydligt vad som är landningssidan och workflow"): says that this is the demo and
 * not the public page, that nothing is kept, and leads back to the template's page. What has been changed is asked about first. The role
 * is written out because display levels 1 and 2 leave out a plain notice under the heading (app/globals.css), and this one says where one is.
 */
function TemplateNote({ slug }: { slug: TemplateSlug }) {
  const [confirm, confirmCard] = useConfirm();
  const back = async () => {
    if (demoFormsChanged(demoDatabase()) && !(await confirm({ ...DISCARD_QUESTION, title: "Lämna demot?", message: "Det du har ändrat i mallen sparas inte.", confirmLabel: "Lämna demot" }))) return;
    leaveDemo(demoTemplateExitHref(slug));
  };
  return <section role="region" aria-label="Du är i demot" className="notice flex flex-wrap items-center gap-x-4 gap-y-3" data-testid="demo-template-note">
    {confirmCard}
    <p className="min-w-0 flex-1 basis-72 text-sm leading-6"><strong className="font-semibold">Du är i demot av Workflow.</strong> Företaget är påhittat. Ändra mallen som du vill. Ändringarna sparas inte när du lämnar demot.</p>
    <Button type="button" variant="outline" className="max-sm:w-full" onClick={() => void back()} data-testid="demo-template-back"><ArrowLeft />Tillbaka till mallen</Button>
  </section>;
}

function TourCard({ onGo, next }: { onGo: (step: TourStep) => void; next: DemoNext | null }) {
  const step = useTourStep();
  const current = step === null ? null : tour[step];
  const phone = useNativeMode();
  const shownText = current ? (phone && current.phoneText) || current.text : null;
  const { on: voiceOn, toggle: toggleVoice, word, available } = useTourVoice(step, shownText);
  if (step === null || !current || !shownText) return null;
  const last = step === tour.length - 1;
  const words = shownText.split(/\s+/);
  // Smaller on a phone and a tablet (2026-11-30: "Guiden tar för stor plats framför allt i mobil men även i padda"): a narrow
  // strip over the bottom menu on a phone, a smaller card in the corner on a tablet, the same card as before on a computer.
  return (
    <section aria-labelledby="demo-tour-title" className="fixed inset-x-2 bottom-24 z-40 rounded-xl border bg-card p-3 shadow-lg sm:inset-x-auto sm:right-4 sm:w-80 lg:bottom-6 lg:right-6 lg:w-96 lg:p-4" data-testid="demo-tour">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium text-primary">Rundtur · steg {step + 1} av {tour.length}</p>
          <h2 id="demo-tour-title" className="mt-0.5 text-sm font-semibold lg:text-base">{current.title}</h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {available ? <IconButton label={voiceOn ? "Stäng av uppläsningen" : "Läs upp"} aria-pressed={voiceOn} className={voiceOn ? "bg-primary/10 text-primary" : undefined} onClick={toggleVoice} data-testid="demo-tour-voice"><Volume2 /></IconButton> : null}
          <IconButton label="Hoppa över rundturen" onClick={() => setTourStep(null)}><X /></IconButton>
        </div>
      </div>
      {/* Uppläsningen markerar ordet som läses (2026-11-30), som undertexten i filmerna. */}
      <p className="mt-1.5 text-sm leading-5 text-muted-foreground lg:mt-2 lg:leading-6" data-testid="demo-tour-text">
        {words.map((text, index) => <Fragment key={index}><span className={cn("rounded-sm transition-colors", voiceOn && index === word && "bg-amber-200 text-foreground dark:bg-amber-400/40")} data-word={index}>{text}</span>{index < words.length - 1 ? " " : null}</Fragment>)}
      </p>
      <div className="mt-2 hidden h-1 overflow-hidden rounded-full bg-muted sm:block lg:mt-3"><div className="h-full rounded-full bg-primary" style={{ width: `${((step + 1) / tour.length) * 100}%` }} /></div>
      <div className="mt-2 flex items-center justify-between gap-2 lg:mt-3">
        <Button type="button" size="sm" variant="ghost" onClick={() => setTourStep(null)}>Hoppa över</Button>
        <div className="flex gap-2">
          {step > 0 ? <Button type="button" size="sm" variant="outline" onClick={() => { setTourStep(step - 1); onGo(tour[step - 1]); }}><ArrowLeft />Tillbaka</Button> : null}
          {last
            ? <><Button type="button" size="sm" variant={next ? "outline" : "default"} onClick={() => { sendDemoEvent("flow_tour_done"); setTourStep(null); }}>Klar</Button>
              {next ? <Button type="button" size="sm" onClick={() => { sendDemoEvent("flow_tour_done"); exitDemo(NEXT_TEXT[next].to); }} data-testid="demo-tour-next">{NEXT_TEXT[next].label}</Button> : null}</>
            : <Button type="button" size="sm" onClick={() => { setTourStep(step + 1); onGo(tour[step + 1]); }}>Nästa</Button>}
        </div>
      </div>
    </section>
  );
}

/**
 * A page the demo does not have keeps its address and says so, with the way back (2026-10-10: it fell back to Översikt in
 * silence while the address stayed).
 */
function NotInDemo({ view }: { view: View }) {
  const title = VIEW_LABEL[view as keyof typeof VIEW_LABEL] ?? "Sidan";
  const native = useNativeMode();
  // Level 1 (audit 2026-10-12): the top bar names the page; one list row says why, and Hem is the way back.
  if (native) return <NativePage testId="demo-unavailable">
    <ListGroup footer="Demot har påhittade uppgifter i webbläsaren. Den här sidan behöver ett riktigt konto och en server.">
      <ListRow type="neutral" icon={Info} title={`${title} finns inte i demot`} chevron={false} wrap />
    </ListGroup>
    <NativeActions><Link href="/?view=stats" data-testid="demo-unavailable-home"><Home />Hem</Link></NativeActions>
  </NativePage>;
  return <div data-testid="demo-unavailable">
    <PageHeader title={title} />
    <Panel title="Inte i demot">
      <p className="text-sm leading-6 text-muted-foreground">{title} går inte att prova i demot. Demot har påhittade uppgifter i webbläsaren, och den här sidan behöver ett riktigt konto och en server.</p>
      <div className="mt-4 flex flex-wrap gap-3"><Button asChild><Link href="/?view=stats">Till Översikt</Link></Button></div>
    </Panel>
  </div>;
}

/**
 * The public demo: the real Cloud workspace rendered against the in-browser demo backend, with "Visa som"
 * for the four invented users and a guided tour. No login, identity, server storage or e-mail is involved.
 */
export function DemoApp({ view, next = null, templatePages = false, unavailable = false, missing = false, report = false, customerId, projectId, taskId, taskType, timeTaskId }: {
  /** The way on after the demo; null in Community, where the visitor already has the installation. */
  next?: DemoNext | null;
  /** The installation has the public pages Mallar, so a template opened from there has a page to go back to. */
  templatePages?: boolean;
  /** Report the visit (which pages, how long) as anonymous numbers; false where the installation cannot count them. */
  report?: boolean;
  view: View; customerId?: string; projectId?: string; taskId?: string; taskType?: string; timeTaskId?: string;
  /** A page of Workflow that the demo does not have (Import, Workflow AI, Abonnemang …): it says so. */
  unavailable?: boolean;
  /** An address no page has (ärende #49.10): "Sidan finns inte", as in Workflow. */
  missing?: boolean;
}) {
  const router = useRouter();
  // Installed during render so that the first requests from child effects already go to the demo backend. A report or
  // file the person asks for says it is not made in the demo as a toast, where they are (2026-10-10).
  installDemoBackend(() => announce(DEMO_REPORTS_UNAVAILABLE));
  // The window the simulator's Demokoppling talks to. Alive on every page of the demo, so an alarm arrives wherever the visitor is.
  useEffect(() => { installDemoMachineHub(); }, []);
  setDemoReporting(report);
  const userId = useDemoUser();
  const modulesOff = useDemoModulesOff();
  const tourStep = useTourStep();
  const native = useNativeMode();
  const content = useDetailLevel();
  const searchParams = useSearchParams();
  const user = demoDatabase().users.find((item) => item.id === userId)!;
  const admin = user.role === "ADMIN";
  // Stable between renders: the workspace reads again whenever its user object changes, so a new object on every address
  // change (a page opened over the page, a tab) would reload it and drop what is open.
  const shellUser = useMemo(() => ({ id: user.id, name: user.name, email: user.email, role: "USER", memberRole: user.role, workflowPermissions: user.permissions, organizationName: DEMO_COMPANY, invoicingOn: true, workProfile: demoWorkProfile(user.permissions), ...(modulesOff ? { modules: enabledModules(modulesOff) } : {}) }), [user, modulesOff]);
  // A template from Mallar: Skapa formulär on every device (2026-12-24), with the note about where the visitor is.
  const template = templatePages && view === "forms" ? demoTemplateOf(searchParams) : null;
  // Which page is shown, and the time when the visit ends (the page is hidden or left).
  useEffect(() => { sendDemoEvent(demoViewKey(view)); }, [view]);
  useEffect(reportDevice, []);
  useEffect(() => {
    const leave = () => { if (document.visibilityState === "hidden") reportTime(); };
    document.addEventListener("visibilitychange", leave);
    window.addEventListener("pagehide", reportTime);
    return () => { document.removeEventListener("visibilitychange", leave); window.removeEventListener("pagehide", reportTime); };
  }, []);
  const switchUser = (id: DemoUserId) => {
    sendDemoEvent("flow_user_switch");
    setDemoUser(id);
  };
  const startTour = () => {
    sendDemoEvent("flow_tour_start");
    setTourStep(0);
    router.push(tour[0].href);
  };
  // Demons introduktion (2026-11-29): valet öppnar demon i vald roll på Översikt, med rundturen om besökaren ville ha guidning.
  // Hoppa över öppnar Översikt som företagsadministratören (standardrollen).
  const chooseIntro = ({ guide, userId: chosen }: DemoIntroChoice) => {
    if (chosen !== userId) switchUser(chosen);
    closeDemoIntro();
    if (guide) startTour();
    else router.push("/?view=stats");
  };
  const skipIntro = () => {
    if (userId !== DEMO_ADMIN_ID) setDemoUser(DEMO_ADMIN_ID);
    closeDemoIntro();
    router.push("/?view=stats");
  };
  const go = (step: TourStep) => {
    if (step.asAdmin && !admin) setDemoUser(DEMO_ADMIN_ID);
    router.push(step.href);
  };
  return (
    <WorkspaceActionsProvider>
      <AppShell user={shellUser} view={view} branding={{ companyName: DEMO_COMPANY, isHintek: false, logoUrl: null }} demo={{ onExit: () => exitDemo() }}>
        {/* At level 1 a page made for a larger screen says it is in display level 2 first, as in Workflow. */}
        {view === "demo" ? <><DemoBellFeed resetKey={userId} /><DemoPage userId={userId} touring={tourStep !== null} onUser={switchUser} onTour={startTour} onExit={() => exitDemo()} next={next ? { label: NEXT_TEXT[next].label, open: next === "account", onGo: () => exitDemo(NEXT_TEXT[next].to) } : null} /><DemoIntro onChoose={chooseIntro} onSkip={skipIntro} /></>
          : missing ? <PageMissing />
          : unavailable && !nativeHidesView(native, content, view, searchParams) ? <NotInDemo view={view} />
          : (view === "administration" || view === "operator_accounts" || view === "company" || view === "company_features") && !admin
          ? <Panel title="Bara för företagsadministratören"><p className="text-sm text-muted-foreground">Byt till Elna under <Link href={DEMO_PAGE_HREF} className="underline underline-offset-2">Demo</Link> för att se företagssidan.</p></Panel>
          : <Workspace key={userId} demo formNote={template ? <TemplateNote slug={template} /> : undefined} user={shellUser} view={view} customerId={customerId} projectId={projectId} taskId={taskId} taskType={taskType} timeTaskId={timeTaskId} />}
        <TourCard onGo={go} next={next} />
      </AppShell>
    </WorkspaceActionsProvider>
  );
}

/** The Demo page is drawn outside the workspace, so the bell reads its notices here; otherwise it shows no figure until another page opens. */
function DemoBellFeed({ resetKey }: { resetKey: string }) {
  useTaskNotificationFeed({ enabled: true, resetKey });
  return null;
}
