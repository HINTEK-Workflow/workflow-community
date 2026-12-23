"use client";

import { useEffect, useState } from "react";
import { DropdownMenu } from "radix-ui";
import { ArrowLeftRight, LifeBuoy } from "lucide-react";
import { api } from "@/features/kfid/api";
import { announce } from "@/lib/workflow/toast";
import { sealWorkspaceCache } from "@/lib/workflow/workspace-cache";
import type { CompanyChoice } from "@/lib/auth/company-switch";
import { formatSwedish } from "@/lib/swedish-time";

const until = (iso: string) => formatSwedish(iso, { dateStyle: "short", timeStyle: "short" });

type Companies = { active: string | null; companies: CompanyChoice[] };

/**
 * Byt företag i profilmenyn (2026-12-18): for a person in more than one company – a Medarbetare too. Read once when the
 * shell opens, so the menu does not grow while it is open; nothing is shown for one company (app/api/security/companies).
 */
export function useCompanyChoices(enabled: boolean) {
  const [data, setData] = useState<Companies | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api<Companies>("/api/security/companies", { cache: "no-store" }).then((answer) => { if (live) setData(answer); }).catch(() => undefined);
    return () => { live = false; };
  }, [enabled]);
  return data;
}

/** The other companies as items of the profile menu, under the heading Byt företag. */
export function CompanySwitchItems({ data }: { data: Companies | null }) {
  const others = data?.companies.filter((company) => company.id !== data.active) ?? [];
  if (!others.length) return null;
  return <>
    <DropdownMenu.Separator className="my-1 h-px bg-border" />
    <DropdownMenu.Label className="px-3 pb-1 pt-2 text-xs font-medium text-muted-foreground">Byt företag</DropdownMenu.Label>
    {others.map((company) => <DropdownMenu.Item key={company.id} data-testid="profile-company-switch"
      className="flex cursor-pointer items-center gap-2 rounded px-3 py-2 outline-none focus:bg-muted"
      onSelect={async () => {
        try {
          await api("/api/security/companies", { method: "POST", body: JSON.stringify({ organizationId: company.id }) });
          // Nothing read for this company is kept while the other one opens (stabil sidladdning steg 7).
          sealWorkspaceCache();
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Reset all tenant-scoped client state when switching companies.
          window.location.assign("/?view=stats");
        } catch (error) { announce((error as Error).message, true); }
      }}>
      <ArrowLeftRight className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate" title={company.name}>{company.name}</span>
      {company.supportUntil ? <span className="ml-auto shrink-0 text-xs text-muted-foreground" data-testid="profile-company-support">Support till {until(company.supportUntil)}</span>
        : company.paused ? <span className="ml-auto shrink-0 text-xs text-muted-foreground">Pausat</span> : null}
    </DropdownMenu.Item>)}
  </>;
}

/**
 * Support som administratör (2026-12-19): while the superadmin stands in a company that asked for support, a line on
 * every page says so – whose company, until when, and that the company sees everything done.
 */
export function SupportBanner({ data }: { data: Companies | null }) {
  const active = data?.companies.find((company) => company.id === data.active);
  if (!active?.supportUntil) return null;
  return <div className="notice mb-4 flex items-center gap-2" role="status" data-testid="support-banner">
    <LifeBuoy className="size-4 shrink-0" aria-hidden="true" />
    <span>Du hjälper {active.name} som support till {until(active.supportUntil)}. Företagets administratör ser allt du öppnar och ändrar. Byt tillbaka till ditt företag i profilmenyn.</span>
  </div>;
}
