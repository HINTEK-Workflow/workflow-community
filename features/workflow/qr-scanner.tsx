"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ScanLine, X } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { SCAN_FOREIGN_TEXT, SCAN_NO_CAMERA_TEXT, workflowScanTarget } from "@/lib/workflow/qr-scan";

/** How often a frame is read, and how large it is drawn for jsQR (a QR label fills a good part of the picture). */
const SCAN_INTERVAL_MS = 250;
const SCAN_WIDTH = 640;
/** How long "Koden hör inte till Workflow" stays after a foreign code has left the picture. */
const FOREIGN_NOTICE_MS = 4000;

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorClass = { new (options: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> };

/**
 * Skanna (2026-12-03): the phone app's camera view. It opens the rear camera (getUserMedia, "environment") full screen and
 * reads QR codes in this browser – with the browser's own BarcodeDetector where there is one, otherwise with jsQR (Apache-2.0),
 * bundled with the app; nothing is loaded from a third party. Only this server's own label addresses are followed (`/r/<id>` a
 * round, `/p/<id>` a place; lib/workflow/qr-scan.ts): the view goes there in its own place, so Bakåt from the round leads to where
 * the person was. Anything else shows "Koden hör inte till Workflow" and is never followed. Without a camera, or when it is
 * denied, a short text says the phone's own camera works too. Stäng returns to where the person was. The scan itself creates
 * nothing: the round's or the place's page decides what opens (lib/workflow/place-scan.ts).
 */
export function QrScanner() {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [state, setState] = useState<"starting" | "scanning" | "unavailable" | "leaving">("starting");
  const [foreign, setForeign] = useState(false);
  const close = useCallback(() => {
    // Opened from the app: back to that page. Opened straight from the home screen shortcut: Hem.
    if (window.history.length > 1) router.back();
    else router.replace("/?view=stats");
  }, [router]);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | null = null;
    let stopped = false;
    let foreignTimer: number | null = null;
    const stop = () => {
      stopped = true;
      if (timer !== null) window.clearTimeout(timer);
      if (foreignTimer !== null) window.clearTimeout(foreignTimer);
      for (const track of stream?.getTracks() ?? []) track.stop();
    };
    const found = (text: string) => {
      const target = workflowScanTarget(text, window.location.origin);
      if (!target) {
        setForeign(true);
        if (foreignTimer !== null) window.clearTimeout(foreignTimer);
        foreignTimer = window.setTimeout(() => setForeign(false), FOREIGN_NOTICE_MS);
        return false;
      }
      stop();
      setState("leaving");
      // In the scanner's place: Bakåt from the round or the place leads to the page the person scanned from.
      router.replace(target);
      return true;
    };
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setState("unavailable"); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      } catch { if (!stopped) setState("unavailable"); return; }
      const video = videoRef.current;
      if (stopped || !video) { stop(); return; }
      video.srcObject = stream;
      try { await video.play(); } catch { /* autoplay of a muted inline video is allowed; a refusal still shows the frames */ }
      if (stopped) return;
      setState("scanning");
      // The browser's own reader where it has one for QR; otherwise jsQR on a canvas.
      const Native = (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
      let detector: Detector | null = null;
      try { if (Native && (!Native.getSupportedFormats || (await Native.getSupportedFormats()).includes("qr_code"))) detector = new Native({ formats: ["qr_code"] }); } catch { detector = null; }
      const decode = detector ? null : (await import("jsqr")).default;
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const tick = async () => {
        if (stopped) return;
        try {
          if (video.readyState >= 2 && video.videoWidth) {
            let text: string | null = null;
            if (detector) text = (await detector.detect(video))[0]?.rawValue ?? null;
            else if (decode && context) {
              const scale = Math.min(1, SCAN_WIDTH / video.videoWidth);
              canvas.width = Math.round(video.videoWidth * scale);
              canvas.height = Math.round(video.videoHeight * scale);
              context.drawImage(video, 0, 0, canvas.width, canvas.height);
              text = decode(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" })?.data ?? null;
            }
            if (text && found(text)) return;
          }
        } catch { /* one unreadable frame; the next is tried */ }
        if (!stopped) timer = window.setTimeout(() => void tick(), SCAN_INTERVAL_MS);
      };
      void tick();
    })();
    return stop;
  }, [router]);
  // Esc closes, as every full-screen view.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  return <div role="dialog" aria-modal="true" aria-label="Skanna" className="fixed inset-0 z-[80] flex flex-col bg-black text-white" data-testid="qr-scanner" data-state={state}>
    <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-[max(env(safe-area-inset-top),0.75rem)]">
      <h1 className="text-base font-semibold">Skanna</h1>
      <IconButton label="Stäng" variant="ghost" className="text-white hover:bg-white/15 hover:text-white" onClick={close} data-testid="qr-scanner-close"><X /></IconButton>
    </div>
    <div className="relative min-h-0 flex-1 overflow-hidden">
      <video ref={videoRef} className={state === "unavailable" ? "hidden" : "absolute inset-0 size-full object-cover"} playsInline muted aria-hidden="true" />
      {state === "scanning" ? <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 size-[min(70vw,18rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 border-white/80 shadow-[0_0_0_100vmax_rgba(0,0,0,0.35)]" /> : null}
      {state === "unavailable" ? <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
        <ScanLine className="size-10 text-white/70" aria-hidden="true" />
        <p role="alert" className="text-base" data-testid="qr-scanner-unavailable">{SCAN_NO_CAMERA_TEXT}</p>
      </div> : null}
    </div>
    <div className="min-h-16 px-6 pb-[max(env(safe-area-inset-bottom),1rem)] pt-3 text-center text-sm" aria-live="polite">
      {foreign ? <p className="font-medium text-amber-300" data-testid="qr-scanner-foreign">{SCAN_FOREIGN_TEXT}</p>
        : state === "scanning" ? <p className="text-white/80">Rikta kameran mot QR-etiketten.</p>
        : state === "starting" ? <p className="text-white/80">Startar kameran…</p>
        : state === "leaving" ? <p className="text-white/80">Öppnar…</p> : null}
    </div>
  </div>;
}
