"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChoiceCard } from "@/components/ui/choice-card";
import { Modal } from "@/features/kfid/ui";
import { cn } from "@/lib/utils";
import { demoDatabase } from "./demo-backend";
import { DEMO_ADMIN_ID, type DemoUserId } from "./demo-data";
import { usePhoneScreen } from "./machine/use-phone-screen";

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
  return <Modal open={open} onOpenChange={(next) => { if (!next) closeDemoIntro(); }} title="Välkommen till demon" nativeScreen={false} fullOnPhone wide>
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
  const phone = usePhoneScreen();
  // One size for all three steps (2026-11-30: "Gör rutan lika stor så den inte hoppar i tre storlekar"): from 640 px the box has
  // a fixed height and a step's content scrolls inside it; on a phone it fills the screen (fullOnPhone), the film the upper half.
  return <div className="flex h-full min-h-full flex-col gap-4 sm:h-[min(38rem,calc(100dvh-9rem))] sm:min-h-0" data-testid="demo-intro">
    <div>
      <p className="text-xs font-medium text-primary" data-testid="demo-intro-step">Steg {step + 1} av {STEPS.length}</p>
      <div className="mt-1.5 grid grid-cols-3 gap-1.5" aria-hidden="true">
        {STEPS.map((name, index) => <span key={name} className={cn("h-1 rounded-full", index <= step ? "bg-primary" : "bg-muted")} />)}
      </div>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto" data-testid="demo-intro-body">
    {step === 0 ? <section className="space-y-3" aria-labelledby="demo-intro-heading">
      <h2 id="demo-intro-heading" ref={heading} tabIndex={-1} className="text-base font-semibold outline-none">Så fungerar Workflow</h2>
      {/* Avstängt ljud från början, så att filmen får starta av sig själv; kontrollerna slår på ljudet. A phone gets its own upright
          version over the upper half of the screen; when that file is missing the wide film plays there instead. */}
      {phone
        ? <video key="phone" poster={DEMO_INTRO_POSTER_PHONE} muted autoPlay controls playsInline preload="metadata" aria-label="Film: så fungerar Workflow"
          className="h-[48dvh] w-full rounded-md border bg-black object-contain" data-testid="demo-intro-film">
          <source src={DEMO_INTRO_FILM_PHONE} type="video/mp4" /><source src={DEMO_INTRO_FILM} type="video/mp4" />
        </video>
        : <video key="wide" src={DEMO_INTRO_FILM} poster={DEMO_INTRO_POSTER} muted autoPlay controls playsInline preload="metadata" aria-label="Film: så fungerar Workflow"
          className="aspect-video max-h-[26rem] w-full rounded-md border bg-black object-contain" data-testid="demo-intro-film" />}
      <p className="text-sm leading-6 text-muted-foreground">Drygt en minut, med text i bilden. Ljudet slår du på i filmen.</p>
    </section>
    : step === 1 ? <section className="space-y-3" aria-labelledby="demo-intro-heading">
      <h2 id="demo-intro-heading" ref={heading} tabIndex={-1} className="text-base font-semibold outline-none">Vill du ha guidning?</h2>
      <p className="text-sm leading-6 text-muted-foreground">Rundturen visar Översikt, Uppgifter, ett projekt, Planering, Tid, ett kundkort och Användare. Du går vidare med Nästa i rutan nere till höger.</p>
      <div className="grid gap-2" role="radiogroup" aria-label="Vill du ha guidning?" data-testid="demo-intro-guide">
        <ChoiceCard name="demo-intro-guide" value="yes" checked={guide} onChange={() => setGuide(true)} title="Ja, visa rundturen" description="Sju korta steg genom de viktigaste sidorna." />
        <ChoiceCard name="demo-intro-guide" value="no" checked={!guide} onChange={() => setGuide(false)} title="Nej, jag klickar runt själv" description="Menyn har allt. Rundturen finns kvar på sidan Demo." />
      </div>
    </section>
    : <section className="space-y-3" aria-labelledby="demo-intro-heading">
      <h2 id="demo-intro-heading" ref={heading} tabIndex={-1} className="text-base font-semibold outline-none">Välj roll</h2>
      <p className="text-sm leading-6 text-muted-foreground">Demon visar det som just den personen ser. Du kan byta roll när som helst under Visa som på sidan Demo.</p>
      <div className="grid gap-2" role="radiogroup" aria-label="Välj roll" data-testid="demo-intro-roles">
        {users.map((user) => <ChoiceCard key={user.id} name="demo-intro-role" value={user.id} checked={userId === user.id} onChange={() => setUserId(user.id)}
          title={user.name} badge={user.title} description={DEMO_ROLE_LINES[user.id]} />)}
      </div>
    </section>}
    </div>
    {/* Knapparna längst ner; stegets innehåll rullar ovanför dem, så raden står alltid på samma ställe. */}
    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t bg-card pt-3" data-testid="demo-intro-actions">
      <Button type="button" variant="ghost" onClick={onSkip} data-testid="demo-intro-skip">Hoppa över</Button>
      <div className="flex flex-wrap gap-2">
        {step > 0 ? <Button type="button" variant="outline" onClick={() => go(step - 1)} data-testid="demo-intro-back"><ArrowLeft />Tillbaka</Button> : null}
        {last
          ? <Button type="button" onClick={() => onChoose({ guide, userId })} data-testid="demo-intro-open"><LogIn />Öppna demon</Button>
          : <Button type="button" onClick={() => go(step + 1)} data-testid="demo-intro-next">Nästa</Button>}
      </div>
    </div>
  </div>;
}
