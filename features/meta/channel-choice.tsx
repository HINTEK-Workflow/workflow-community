"use client";

import Link from "next/link";
import { Plug } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import type { LinkedInView } from "@/lib/linkedin/server";
import type { MetaView } from "@/lib/meta/server";

/**
 * Kanalerna (Inlägg and a group's Inställningar, 2026-12-01): Facebook, Instagram and LinkedIn as boxes. A channel that cannot be
 * used yet is greyed – a chosen box can always be unticked – and its reason stands right beside it with "Slå på under Kopplingar", a
 * link to the channel's own card under Kopplingar → Webb och sociala medier.
 */
export const META_CARD = "/?view=advanced&section=web#web-area-meta";
export const LINKEDIN_CARD = "/?view=advanced&section=web#web-area-linkedin";

export type Channels = { toFacebook: boolean; toInstagram: boolean; toLinkedIn: boolean };

function Reason({ id, text, href, testId }: { id: string; text: string; href: string; testId: string }) {
  return <span id={id} className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground" data-testid={testId}>
    <span>{text}</span>
    <Link href={href} className="inline-flex min-h-11 items-center gap-1 font-medium text-primary underline-offset-2 hover:underline" data-testid={`${testId}-link`}><Plug className="size-3.5" aria-hidden="true" />Slå på under Kopplingar</Link>
  </span>;
}

export function ChannelChoices({ value, onChange, connection, linkedin, metaBlock, linkedInBlock, prefix }: {
  value: Channels; onChange: (key: keyof Channels, on: boolean) => void;
  connection: MetaView | null; linkedin: LinkedInView | null;
  /** Why Facebook and Instagram cannot be used now, or null (features/meta/posts-page.tsx, publishBlock). */
  metaBlock: string | null;
  /** Why LinkedIn cannot be used now, or null. */
  linkedInBlock: string | null;
  /** The test ids' and the ids' start: post → post-to-facebook, post-linkedin-reason. */
  prefix: string;
}) {
  const noInstagram = !connection?.instagram;
  const instagramReason = metaBlock ?? (noInstagram ? (connection?.page ? "Sidan har inget Instagramkonto kopplat." : "Koppla Instagram under Kopplingar först.") : null);
  const row = (key: keyof Channels, label: string, reason: string | null, href: string, reasonId: string) => {
    const greyed = Boolean(reason) && !value[key];
    return <div key={key} className="flex flex-wrap items-center gap-x-3">
      <label className={cn("flex min-h-11 items-center gap-2 text-sm", greyed ? "cursor-not-allowed text-muted-foreground" : "cursor-pointer")}>
        <Checkbox checked={value[key]} disabled={greyed} aria-describedby={reason ? reasonId : undefined} onCheckedChange={(on) => onChange(key, on === true)} data-testid={`${prefix}-to-${key.slice(2).toLowerCase()}`} />
        {label}
      </label>
      {reason ? <Reason id={reasonId} text={reason} href={href} testId={reasonId} /> : null}
    </div>;
  };
  return <div className="space-y-0.5" role="group" aria-label="Kanaler" data-testid={`${prefix}-channels`}>
    {row("toFacebook", `Facebook${connection?.page ? ` (${connection.page.name})` : ""}`, metaBlock, META_CARD, `${prefix}-facebook-reason`)}
    {row("toInstagram", `Instagram${connection?.instagram?.username ? ` (@${connection.instagram.username})` : ""}`, instagramReason, META_CARD, `${prefix}-instagram-reason`)}
    {row("toLinkedIn", `LinkedIn${linkedin?.author ? ` (${linkedin.author.name})` : ""}`, linkedInBlock, LINKEDIN_CARD, `${prefix}-linkedin-reason`)}
  </div>;
}
