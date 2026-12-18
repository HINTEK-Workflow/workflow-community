"use client";

import { ChevronDown, MapPin, Phone } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { Button } from "@/components/ui/button";
import { ListGroup, ListRow } from "@/components/native";
import { callTargets, destinationText, navigateHref, type Destination } from "@/lib/workflow/contact-links";

/**
 * Ring och Navigera (2026-10-12): "Ring <namn>" (tel:-länk) per telefonnummer som finns och "Navigera" (kartlänk till
 * platsens adress eller position). Bara det som finns ger en knapp; finns inget ritas ingenting. Visning 1 ritar rader i
 * en grupp (ListRow, 44 px), visning 2–3 vanliga knappar. Länkar bara – ingen data hämtas och inget nytt anrop görs.
 */
export function ContactActions({ name, phone, mobile, destination, native = false, testId = "contact-actions" }: {
  name?: string | null; phone?: string | null; mobile?: string | null; destination?: Destination | null; native?: boolean; testId?: string;
}) {
  const calls = callTargets({ name, phone, mobile });
  const navigate = navigateHref(destination);
  if (!calls.length && !navigate) return null;
  const where = destination ? destinationText(destination) : "";
  if (native) return <ListGroup testId={testId}>
    {/* A call goes to the phone's own app; the map opens beside Workflow. */}
    {calls.map((call) => <ListRow key={call.key} type="customer" icon={Phone} title={call.label} subtitle={call.number} href={call.href} testId={`contact-call-${call.key}`} />)}
    {navigate ? <ListRow type="customer" icon={MapPin} title="Navigera" subtitle={where || "Till platsen"} onClick={() => window.open(navigate, "_blank", "noopener")} testId="contact-navigate" /> : null}
  </ListGroup>;
  // One button Ring (2026-12-14): the name is the page's title already, and two long buttons cut it. Two numbers are a choice in its menu.
  return <div className="flex min-w-0 flex-wrap gap-2" data-testid={testId}>
    {calls.length === 1 ? <Button asChild variant="outline"><a href={calls[0].href} aria-label={calls[0].label} title={`${calls[0].label}, ${calls[0].number}`} data-testid={`contact-call-${calls[0].key}`}><Phone />Ring</a></Button>
      : calls.length ? <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild><Button type="button" variant="outline" aria-label={name?.trim() ? `Ring ${name.trim()}` : undefined} data-testid="contact-call-menu"><Phone />Ring<ChevronDown /></Button></DropdownMenu.Trigger>
        <DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={6} className="z-50 min-w-52 max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-1.5 shadow-lg">
          {calls.map((call) => <DropdownMenu.Item key={call.key} asChild><a href={call.href} data-testid={`contact-call-${call.key}`} className="flex cursor-pointer items-center justify-between gap-4 rounded-md px-2 py-2 text-sm outline-none touch:min-h-11 data-[highlighted]:bg-secondary">
            <span>{call.key === "mobile" ? "Mobil" : "Telefon"}</span><span className="tabular-nums text-muted-foreground">{call.number}</span></a></DropdownMenu.Item>)}
        </DropdownMenu.Content></DropdownMenu.Portal>
      </DropdownMenu.Root> : null}
    {navigate ? <Button asChild variant="outline"><a href={navigate} target="_blank" rel="noopener noreferrer" data-testid="contact-navigate"><MapPin />Navigera</a></Button> : null}
  </div>;
}
