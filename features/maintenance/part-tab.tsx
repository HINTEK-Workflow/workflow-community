"use client";

import type { ReactNode } from "react";

/**
 * The top of a tab on the machine's card (2026-12-07: "Strukturera upp knappar och texter bättre … gå igenom alla
 * flikarna"): one short line on what the tab holds, and the tab's own action (Ny …, Koppla …, Ta foto) to the right – the same
 * row as the Bildkarta's. An empty tab instead shows the shared `Empty` with the same action and line, so every tab reads alike.
 */
export function TabTop({ help, children, testId }: { help: ReactNode; children?: ReactNode; testId?: string }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid={testId}>
    <p className="min-w-0 flex-1 basis-56 text-xs text-muted-foreground">{help}</p>
    {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
  </div>;
}
