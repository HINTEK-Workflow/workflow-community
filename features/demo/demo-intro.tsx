"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChoiceCard } from "@/components/ui/choice-card";
import { DialogActions, Modal } from "@/features/kfid/ui";
import { holdCookieNotice } from "@/lib/analytics/consent-client";
import { useFilmFullscreen } from "@/lib/use-film-fullscreen";
import { cn } from "@/lib/utils";
import { demoDatabase } from "./demo-backend";
import { DEMO_ADMIN_ID, type DemoUserId } from "./demo-data";
import { usePhoneLying, usePhoneScreen } from "./machine/use-phone-screen";

// Demons introduktion (2026-11-29: "alldeles för otydlig och intetsägande, särskilt i mobil"): en ruta över Demo-sidan
// med tre steg – en kort film om hela Workflow, frågan om guidning och valet av roll. Den visas varje gång demon öppnas (varje
// sidladdning av Demo-sidan); inget sparas om att den har visats, bara i den här sidans minne så att den inte kommer tillbaka
// när besökaren går fram och tillbaka i menyn.

/** Filmen ligger på egen server bland landningssidans filer (public/landing), inget hämtas från tredje part. Undertexten är inbränd. */
export const DEMO_INTRO_FILM = "/landing/demo-intro.mp4";
export const DEMO_INTRO_POSTER = "/landing/demo-intro-poster.webp";
/** The phone's own version (2026-11-30: "Filmen kan vara halva mobilens överdel"): the app in its phone view, 4:5 upright. */
export const DEMO_INTRO_FILM_PHONE = "/landing/demo-intro-mobil.mp4";
export const DEMO_INTRO_POSTER_PHONE = "/landing/demo-intro-mobil-poster.webp";

/** En mening per roll i demon: vad man ser som den personen. Samma ordning som Visa som. */
export const DEMO_ROLE_LINES: Record<DemoUserId, string> = {
  "demo-elna": "Ser hela företaget: översikten, projekten, planeringen, offerterna och användarna.",
  "demo-elis": "Ser sina egna arbetsordrar och kontroller, tar tid och fyller i protokoll.",
  "demo-elin": "Följer teamets arbete och tid. Kan läsa och rapportera men inte ändra.",
  "demo-elon": "Gör kontroller med protokoll och har ett veckomål på 32 timmar.",
};

/** Vad besökaren valde: rundturen eller inte, och i vilken roll demon öppnas. */
export type DemoIntroChoice = { guide: boolean; userId: DemoUserId };

const STEPS = ["Film", "Guidning", "Roll"] as const;

// Rutan öppen eller inte, i minnet för den här sidladdningen. En ny sidladdning (eller /demo) börjar om med rutan.
// Demon öppnas när sidladdningen börjar på sidan Demo (/demo leder dit). En länk till en annan sida i demon eller till
// maskinkopplingen (#maskin) öppnar den sidan direkt, och rutan kommer då inte när besökaren senare går till Demo i menyn.
// Läst en gång när demons kod laddas, alltså i sidladdningens början.
const startedOnDemoPage = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "demo" && window.location.hash !== "#maskin";
const store = { open: false, shown: !startedOnDemoPage, listeners: new Set<() => void>() };
const notify = () => store.listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => { store.listeners.add(listener); return () => { store.listeners.delete(listener); }; };
let leaving: ReturnType<typeof setTimeout> | null = null;
/** Öppnar rutan, eller (once) bara första gången under den här sidladdningen. */
export function openDemoIntro(once = false) {
  // Samma sida monterades om direkt (Reacts provläge): rutan står kvar som den var.
  if (leaving) { clearTimeout(leaving); leaving = null; if (once) return; }
  if (once && store.shown) return;
  store.shown = true;
  store.open = true;
  notify();
}
export function closeDemoIntro() {
  store.shown = true;
  store.open = false;
  notify();
}
/** Sidan Demo lämnas: rutan stängs, så att den inte står öppen nästa gång besökaren kommer tillbaka i menyn. */
export function leaveDemoIntro() {
  leaving = setTimeout(() => { leaving = null; closeDemoIntro(); }, 0);
}
export const useDemoIntroOpen = () => useSyncExternalStore(subscribe, () => store.open, () => false);

export function DemoIntro({ onChoose, onSkip }: { onChoose: (choice: DemoIntroChoice) => void; onSkip: () => void }) {
  const open = useDemoIntroOpen();
  // One question at a time: the cookie card lay over the introduction's buttons. It comes when the box is closed; nothing is set before it is answered.
  useEffect(() => open ? holdCookieNotice() : undefined, [open]);
  return <Modal open={open} onOpenChange={(next) => { if (!next) closeDemoIntro(); }} title="Välkommen till demot" nativeScreen={false} fullOnPhone wide>
    {/* Nytt innehåll varje gång rutan öppnas: steg 1 och filmen från början. */}
    {open ? <IntroSteps onChoose={onChoose} onSkip={onSkip} /> : null}
  </Modal>;
}

function IntroSteps({ onChoose, onSkip }: { onChoose: (choice: DemoIntroChoice) => void; onSkip: () => void }) {
  const [step, setStep] = useState(0);
  const [guide, setGuide] = useState(true);
  const [userId, setUserId] = useState<DemoUserId>(DEMO_ADMIN_ID);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  // Efter Nästa eller Tillbaka står fokus på stegets rubrik, så att en skärmläsare läser det nya steget (inte vid öppnandet).
  useEffect(() => { if (moved.current) heading.current?.focus(); }, [step]);
  const go = (next: number) => { moved.current = true; setStep(next); };
  const last = step === STEPS.length - 1;
  const users = demoDatabase().users;
  // One size for all three steps (2026-11-30: "Gör rutan lika stor så den inte hoppar i tre storlekar"): from 640 px the box has
  // a fixed height and a step's content scrolls inside it; on a phone, upright or on its side, it fills the screen (fullOnPhone,
  // .demo-intro-steps in app/globals.css).
  return <div className="demo-intro-steps" data-testid="demo-intro">
    <div>
      <p className="text-xs font-medium text-primary" data-testid="demo-intro-step">Steg {step + 1} av {STEPS.length}</p>
      <div className="mt-1.5 grid grid-cols-3 gap-1.5" aria-hidden="true">
        {STEPS.map((name, index) => <span key={name} className={cn("h-1 rounded-full", index <= step ? "bg-primary" : "bg-muted")} />)}
      </div>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto" data-testid="demo-intro-body">
    {step === 0 ? <section className="space-y-3" aria-labelledby="demo-intro-heading">
      <h2 id="demo-intro-heading" ref={heading} tabIndex={-1} className="text-base font-semibold outline-none">Så fungerar Workflow</h2>
      <IntroFilm />
      <p className="text-sm leading-6 text-muted-foreground">Drygt en minut, med text i bilden. Ljudet slår du på i filmen.</p>
    </section>
    : step === 1 ? <section className="space-y-3" aria-labelledby="demo-intro-heading">
      <h2 id="demo-intro-heading" ref={heading} tabIndex={-1} className="text-base font-semibold outline-none">Vill du ha guidning?</h2>
      <p className="text-sm leading-6 text-muted-foreground">Rundturen visar Översikt, Uppgifter, ett projekt, Planering, Tid, ett kundkort och Användare. Du går vidare med Nästa i rutan längst ner.</p>
      <div className="grid gap-2" role="radiogroup" aria-label="Vill du ha guidning?" data-testid="demo-intro-guide">
        <ChoiceCard name="demo-intro-guide" value="yes" checked={guide} onChange={() => setGuide(true)} title="Ja, visa rundturen" description="Sju korta steg genom de viktigaste sidorna." />
        <ChoiceCard name="demo-intro-guide" value="no" checked={!guide} onChange={() => setGuide(false)} title="Nej, jag klickar runt själv" description="Menyn har allt. Rundturen finns kvar på sidan Demo." />
      </div>
    </section>
    : <section className="space-y-3" aria-labelledby="demo-intro-heading">
      <h2 id="demo-intro-heading" ref={heading} tabIndex={-1} className="text-base font-semibold outline-none">Välj roll</h2>
      <p className="text-sm leading-6 text-muted-foreground">Demot visar det som just den personen ser. Du kan byta roll när som helst under Visa som på sidan Demo.</p>
      <div className="grid gap-2" role="radiogroup" aria-label="Välj roll" data-testid="demo-intro-roles">
        {users.map((user) => <ChoiceCard key={user.id} name="demo-intro-role" value={user.id} checked={userId === user.id} onChange={() => setUserId(user.id)}
          title={user.name} badge={user.title} description={DEMO_ROLE_LINES[user.id]} />)}
      </div>
    </section>}
    </div>
    {/* The dialog's shared actions row (DialogActions), the same in every step and width (2026-12-02: "knapparna är slarvigt
        placerade"): Hoppa över as a quiet text button to the left, Tillbaka and Nästa/Öppna demon together to the right. Tillbaka keeps
        its place (hidden) in step 1 and the main button one width, so nothing moves between the steps; when the row does not fit, the
        right-hand pair goes under Hoppa över as one, in every step alike. The step's content scrolls above the row. */}
    <DialogActions className="demo-intro-actions justify-between">
      <Button type="button" variant="ghost" className="text-muted-foreground" onClick={onSkip} data-testid="demo-intro-skip">Hoppa över</Button>
      <div className="demo-intro-actions-end">
        <Button type="button" variant="outline" onClick={() => go(step - 1)} disabled={step === 0} aria-hidden={step === 0 || undefined} tabIndex={step === 0 ? -1 : undefined}
          className={step === 0 ? "invisible" : undefined} data-testid="demo-intro-back"><ArrowLeft />Tillbaka</Button>
        {last
          ? <Button type="button" className="demo-intro-main" onClick={() => onChoose({ guide, userId })} data-testid="demo-intro-open"><LogIn />Öppna demot</Button>
          : <Button type="button" className="demo-intro-main" onClick={() => go(step + 1)} data-testid="demo-intro-next">Nästa</Button>}
      </div>
    </DialogActions>
  </div>;
}

/**
 * The film (2026-12-02: "fel storlek", "följer inte med när man vänder telefonen"). Always as wide as the box, in the film's own
 * proportions, so there are no black edges: an upright phone plays its own 4:5 version, every other screen the wide one. A phone
 * turned on its side gets the film over the whole screen (the browser's full screen when it allows it, else the film covers the
 * screen, .demo-intro-film in app/globals.css), as decided 2026-11-30; turned back it is in the box again (2026-12-23: the same rule as
 * the landing pages' player, lib/use-film-fullscreen.ts). Moving between the two versions keeps the second, the sound and whether it
 * plays. It is the same video element for both: full screen is lost when the element goes, and so is the visitor's tap that lets it
 * play with sound. Muted from the start, so that it may start by itself; the controls turn the sound on.
 */
function IntroFilm() {
  const phone = usePhoneScreen();
  const lying = usePhoneLying();
  const upright = phone && !lying;
  const video = useRef<HTMLVideoElement>(null);
  const { whenInPage } = useFilmFullscreen(video);
  /** The version the element has loaded, and where the film was when the other one was chosen. */
  const loaded = useRef(upright);
  const kept = useRef<{ at: number; paused: boolean } | null>(null);
  useEffect(() => whenInPage(() => {
    const element = video.current;
    if (!element || loaded.current === upright) return;
    loaded.current = upright;
    // Turned again before the last version was loaded: the place it was to go to still holds.
    if (!kept.current && element.currentTime > 0) kept.current = { at: element.currentTime, paused: element.paused };
    // New <source> elements are not read until the element is told to load.
    element.load();
  }), [upright, whenInPage]);
  const resume = (element: HTMLVideoElement) => {
    const place = kept.current;
    if (!place) return;
    kept.current = null;
    if (!Number.isFinite(element.duration) || place.at < element.duration) element.currentTime = place.at;
    if (place.paused) { element.pause(); return; }
    // A film with sound may not start by itself everywhere: it then goes on without sound.
    void element.play().catch((cause: unknown) => {
      if ((cause as Error)?.name !== "NotAllowedError") return;
      element.muted = true;
      void element.play().catch(() => undefined);
    });
  };
  // When the phone's own version is missing, the wide film plays in its place.
  const files = upright ? [DEMO_INTRO_FILM_PHONE, DEMO_INTRO_FILM] : [DEMO_INTRO_FILM];
  return <video ref={video} muted autoPlay controls playsInline preload="metadata" aria-label="Film: så fungerar Workflow" data-testid="demo-intro-film"
    data-version={upright ? "upright" : "wide"} data-lying={lying || undefined} poster={upright ? DEMO_INTRO_POSTER_PHONE : DEMO_INTRO_POSTER}
    className={cn("demo-intro-film", upright ? "demo-intro-film-upright" : "demo-intro-film-wide")} onLoadedMetadata={(event) => resume(event.currentTarget)}>
    {files.map((src) => <source key={src} src={src} type="video/mp4" />)}
  </video>;
}
