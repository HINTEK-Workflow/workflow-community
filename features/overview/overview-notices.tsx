"use client";

import Link from "next/link";
import { Rocket, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FoldRow } from "@/features/kfid/ui";
import { ReleaseNotice } from "@/features/workflow/release-notice";

/**
 * Översikt, arbetet först (2026-12-21): Ställ in Workflow and the notice after an update are ONE slim row under the
 * heading instead of a box each. The row names what it holds; opened, everything that could be done in the boxes is there.
 */
export function OverviewNotices({ setup, release }: {
  setup: { onLater: () => void } | null;
  release: { version: string; onSeen: () => void } | null;
}) {
  if (!setup && !release) return null;
  const Icon = setup ? Rocket : Sparkles;
  return <FoldRow testId="overview-notices" className="mb-4 rounded-xl border bg-secondary/40 px-3 [&>summary]:min-h-[var(--control-h)]"
    summary={<span className="flex min-w-0 items-center gap-2 text-sm">
      <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 truncate">
        {setup ? <span className="font-medium">Ställ in Workflow</span> : null}
        {setup && release ? <span aria-hidden="true"> · </span> : null}
        {release ? <span role="status">Nytt i version {release.version}</span> : null}
      </span>
    </span>}>
    {setup ? <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm" data-testid="setup-banner">
      <p className="min-w-0 flex-1 basis-60">Guiden har några korta steg. Bara avtalet måste godkännas, resten kan du hoppa över.</p>
      <Button asChild className="mobile-form-action"><Link href="/?view=setup">Starta guiden</Link></Button>
      <Button type="button" variant="ghost" className="mobile-form-action" onClick={setup.onLater}>Inte nu</Button>
    </div> : null}
    {release ? <ReleaseNotice version={release.version} onSeen={release.onSeen} inRow /> : null}
  </FoldRow>;
}
