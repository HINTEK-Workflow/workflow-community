"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronUp, Compass, Cpu, LogOut, PlayCircle, Rocket, Users } from "lucide-react";
import { PageHeader } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { Panel } from "@/features/kfid/ui";
import { personInitials, personSolidTone } from "@/features/workflow/person-tone";
import { demoVersionText } from "@/lib/demo";
import { currentAppVersion } from "@/lib/release-notes";
import { cn } from "@/lib/utils";
import { demoDatabase } from "./demo-backend";
import { DEMO_COMPANY, type DemoUserId } from "./demo-data";
import { DemoMachinePage } from "./machine/machine-page";
import { DemoStartCard } from "./machine/start-card";
import { useComputerScreen, usePhoneScreen } from "./machine/use-phone-screen";
import { InstallApp } from "@/features/workflow/install-app";
import { leaveDemoIntro, openDemoIntro } from "./demo-intro";

// The Demo page (2026-11-05: "där görs alla val och information och koppling mot PLC osv så inte översikt sidan förstörs"):
// what the visit is, who it is seen as, and the machine connection. Every other page of the demo looks as in a real company.
// Since 2026-11-29 the visit starts with the introduction over this page (demo-intro.tsx: film, guidning, roll).
// Since 2026-11-30 (2026-11-30: "gör som det ligger som ett 'testa maskinkoppling i demot'", "maskin skall inte alls visas i mobil eller
// padda bara dess start sidan efter välkommen rutan"): a computer sees one card, Testa maskinkoppling i demot, that opens the three
// windows and the steps; a phone or tablet sees no machine connection at all. A link to #maskin opens it straight away on a computer.
// Open or not is kept in this page load's memory, so the steps are still open when the visitor comes back from a work order.
const machine = { open: false };
const startsOpen = () => machine.open || (typeof window !== "undefined" && window.location.hash === "#maskin");

export function DemoPage({ userId, touring, onUser, onTour, onExit, next = null }: { userId: string; touring: boolean; onUser: (id: DemoUserId) => void; onTour: () => void; onExit: () => void; /** What the visitor can do next: Skapa konto, or be told when Cloud opens. */ next?: { label: string; open: boolean; onGo: () => void } | null }) {
  const phone = usePhoneScreen();
  const computer = useComputerScreen();
  const [machineOpen, setOpen] = useState(startsOpen);
  const setMachineOpen = (open: boolean) => { machine.open = open; setOpen(open); };
  const machineRef = useRef<HTMLDivElement>(null);
  // The introduction, once per page load that started here (demo-intro.tsx decides); it closes when the page is left.
  useEffect(() => { openDemoIntro(true); return leaveDemoIntro; }, []);
  useEffect(() => {
    const onHash = () => { if (window.location.hash === "#maskin") setMachineOpen(true); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const openMachine = () => {
    setMachineOpen(true);
    window.setTimeout(() => machineRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };
  const users = <Panel icon={Users} title="Visa som" description="Byt person för att se vad varje roll ser.">
    <div className="flex flex-wrap gap-2" role="group" aria-label="Visa som" data-testid="demo-users">
      {demoDatabase().users.map((user) => <Button key={user.id} type="button" variant={userId === user.id ? "default" : "outline"} size={phone ? "sm" : undefined} className={cn("h-auto justify-start gap-2 text-left", phone ? "min-h-10 py-1" : "min-h-11 py-1.5")} aria-pressed={userId === user.id} title={phone ? `${user.name}, ${user.title}` : undefined} onClick={() => onUser(user.id)}>
        <span className={cn("flex shrink-0 items-center justify-center rounded-full font-semibold text-white", phone ? "size-6 text-[0.65rem]" : "size-7 text-xs", personSolidTone(user.id))} aria-hidden="true">{personInitials(user.name)}</span>
        <span className="min-w-0"><span className="block font-medium">{phone ? user.name.split(" ")[0] : user.name}</span>{phone ? null : <span className="block text-xs font-normal opacity-80">{user.title}</span>}</span>
      </Button>)}
    </div>
  </Panel>;
  return <div className="space-y-6" data-testid="demo-page">
    <PageHeader title="Demo" actions={<>
        <Button type="button" variant="outline" onClick={() => openDemoIntro()} data-testid="demo-intro-again"><PlayCircle />Introduktion</Button>
        <Button type="button" disabled={touring} onClick={onTour} data-testid="demo-tour-start"><Compass />Rundtur</Button>
        <Button type="button" variant="outline" onClick={onExit} data-testid="demo-exit"><LogOut />Avsluta demot</Button>
      </>} />
    {/* Under the heading instead of as its description: a phone hides a page's description, and this has to be read there too. */}
    <p className="text-sm leading-6 text-muted-foreground" data-testid="demo-info">{DEMO_COMPANY}. {/* The side menu says the rest from 1024 px (resa 5, 2026-11-06: the same text three times); a phone has no side menu. */}<span className="lg:hidden">Påhittade uppgifter. Inget sparas, och allt nollställs när sidan laddas om. </span>Ingen e-post skickas. <span data-testid="demo-version">{demoVersionText(currentAppVersion())}.</span></p>
    {users}
    {next ? <Panel icon={Rocket} title="Vill ni använda Workflow i ert företag?" description={next.open ? "Skapa ett konto och prova med era egna uppgifter." : "Cloud är inte öppet än. Skriv din e-post, så får du veta när det öppnar."}>
      <Button type="button" onClick={next.onGo} data-testid="demo-next">{next.label}</Button>
    </Panel> : null}
    {computer ? (machineOpen
      ? <div ref={machineRef} className="scroll-mt-20 space-y-6" data-testid="demo-machine-open">
        <Panel icon={Cpu} title="Testa maskinkoppling i demot" description="Tre fönster som hör ihop: Workflow, en simulerad maskin och en operatörsterminal." actions={<Button type="button" size="sm" variant="ghost" onClick={() => setMachineOpen(false)} data-testid="demo-machine-close"><ChevronUp />Dölj</Button>}>
          <DemoStartCard />
        </Panel>
        <DemoMachinePage canOpenEvents={demoDatabase().users.find((user) => user.id === userId)?.role === "ADMIN"} />
      </div>
      : <Panel icon={Cpu} title="Testa maskinkoppling i demot" description="Se hur ett larm från en maskin blir en arbetsorder i Workflow. Det tar några minuter, steg för steg.">
        <div className="flex flex-wrap items-center justify-between gap-3" data-testid="demo-machine-try-card">
          <p className="min-w-0 flex-1 basis-64 text-sm leading-6 text-muted-foreground">Du öppnar en simulerad maskin i ett eget fönster, löser ut ett larm och ser arbetsordern komma in här.</p>
          <Button type="button" onClick={openMachine} data-testid="demo-machine-try">Testa maskinkopplingen</Button>
        </div>
      </Panel>) : null}
    {/* A phone or tablet opened through an ad (2026-11-08): the way to put the demo on the home screen, said for that device. */}
    <div className="md:hidden" data-testid="demo-install"><InstallApp /></div>
  </div>;
}
