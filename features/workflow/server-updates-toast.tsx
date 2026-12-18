"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { api } from "@/features/kfid/api";
import { indicatorText } from "@/features/workflow/indicator-tone";
import { SERVER_UPDATES_HREF, serverToastDue, serverUpdateToastText, type ServerView } from "@/lib/ops/host-status";
import { cn } from "@/lib/utils";

/** What this browser remembers: the sign-in (its time) whose notice was closed. */
const CLOSED_KEY = "hwf-server-updates-toast";
const closedLogin = () => { try { return window.localStorage.getItem(CLOSED_KEY); } catch { return null; } };
const rememberClosed = (login: string) => { try { window.localStorage.setItem(CLOSED_KEY, login); } catch { /* it may come again after a reload */ } };

export type ServerUpdatesNoticeState = { text: string; close: () => void } | null;

/**
 * Serveruppdateringar väntar (2026-11-06: "en toast som ligger i toppen på sidan som påminner varje gång att det finns
 * uppdatering, när jag loggat in"): once per sign-in, for the superadmin only (the server checks the role again), read from the
 * same status files as Servrar och uppdateringar. It stays until it is closed or Visa is chosen. Read once in the workspace, so
 * a new page does not ask again.
 */
export function useServerUpdatesNotice(enabled: boolean): ServerUpdatesNoticeState {
  const [shown, setShown] = useState<{ text: string; login: string } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void api<{ servers: ServerView[]; login: string | null }>("/api/superadmin/server-updates", { cache: "no-store", signal: controller.signal })
      .then((data) => {
        const text = serverUpdateToastText(data.servers);
        if (text && data.login && serverToastDue({ role: "SUPERADMIN", text, login: data.login, closed: closedLogin() })) setShown({ text, login: data.login });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [enabled]);
  if (!enabled || !shown) return null;
  return { text: shown.text, close: () => { rememberClosed(shown.login); setShown(null); } };
}

/**
 * The notice itself: a small toast at the foot of the window (2026-12-13: "Räcker att det är en liten toast"; the line under
 * the heading, 2026-11-12, took room and left a gap in Inställningar when it was closed). At the foot it never covers the head's
 * buttons and stands clear of the round buttons to the right; closed with its cross.
 */
export function ServerUpdatesNotice({ notice }: { notice: NonNullable<ServerUpdatesNoticeState> }) {
  const router = useRouter();
  return <div role="status" data-testid="server-updates-toast" data-placement="toast"
    className="fixed bottom-6 left-1/2 z-40 flex w-max max-w-[min(30rem,calc(100vw-2rem))] -translate-x-1/2 items-start gap-3 rounded-lg border bg-card px-3 py-2 shadow-lg max-lg:bottom-[calc(9.5rem+env(safe-area-inset-bottom))] print:hidden">
    <AlertCircle className={cn("mt-1 size-4 shrink-0", indicatorText("warning"))} aria-hidden="true" />
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
      <p className="min-w-0 flex-1 text-sm leading-6 text-foreground">{notice.text}</p>
      <Button type="button" size="sm" variant="outline" data-testid="server-updates-toast-show" onClick={() => { notice.close(); router.push(SERVER_UPDATES_HREF); }}>Visa</Button>
    </div>
    <IconButton label="Stäng meddelande" onClick={notice.close}><X /></IconButton>
  </div>;
}
