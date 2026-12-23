import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Ett stort kort med avsnitt (2026-12-21, Företagsuppgifter: "I stället för två fält och flera kort. Gör ett stort kort som är bra
 * strukturerat. Som innehåller allt"). One form in one card: each part has its name and a line about it to the left and its fields to
 * the right, with a thin line between the parts. Where the card is narrow the name stands over the fields.
 */
export function FormSections({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("@container", className)}><div className="divide-y">{children}</div></div>;
}

export function FormSection({ title, description, children, testId }: { title: string; description?: string; children: ReactNode; testId?: string }) {
  return <section aria-label={title} data-testid={testId} data-form-section="" className="grid gap-x-8 gap-y-3 py-6 first:pt-1 last:pb-1 @2xl:grid-cols-[13rem_minmax(0,1fr)]">
    <div className="min-w-0"><h3 className="text-sm font-semibold">{title}</h3>{description ? <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p> : null}</div>
    <div className="min-w-0 space-y-4">{children}</div>
  </section>;
}

/** The fields of a section: two beside each other, three on a wide card. For grids that also stand outside a FormSections. */
export const FORM_SECTION_GRID = "@5xl:grid-cols-3";
