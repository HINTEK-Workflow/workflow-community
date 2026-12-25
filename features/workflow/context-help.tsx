"use client";

import { Info } from "lucide-react";
import { Popover } from "radix-ui";
import { cn } from "@/lib/utils";

/**
 * The (i) beside a choice that opens a short explanation – the control's moment help, shared by the forms, the machine's Nyckeltal
 * (`side="top"`, 2026-12-07) and Formulärbyggaren (2026-12-23). A click beside it or Escape closes it, and it is drawn on top of
 * the page, so no panel clips it and nothing on the page moves. Errors and warnings never go in here: they are always shown.
 */
export function ContextHelp({ label, text, align = "right", side = "bottom", className }: { label: string; text: string; align?: "left" | "right"; side?: "bottom" | "top"; className?: string }) {
  return (
    <Popover.Root>
      <Popover.Trigger
        type="button"
        className={cn("context-help flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}
        aria-label={`Läs mer om ${label}`}
        title={`Läs mer om ${label}`}
      >
        <Info className="size-4" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content side={side} align={align === "left" ? "start" : "end"} sideOffset={4} collisionPadding={8} aria-label={label} data-testid="context-help-text"
          className="z-[70] w-72 max-w-[calc(100vw-1rem)] rounded-lg border bg-popover p-3 text-xs leading-5 text-popover-foreground shadow-lg focus:outline-none">
          {text}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Any heading, label or tick box with its explanation behind the (i) beside it; without a text it is the children alone (2026-12-24). */
export function WithHelp({ label, help, className, children }: { label: string; help?: string; className?: string; children: React.ReactNode }) {
  return help ? <span className={cn("flex min-w-0 items-center gap-1", className)}>{children}<ContextHelp label={label} text={help} align="left" className="lg:-my-1.5" /></span> : <>{children}</>;
}

/** A field's label with its explanation behind the (i). The (i) stands outside the label, so the field is still named by the label alone. */
export function HelpLabel({ htmlFor, label, help }: { htmlFor: string; label: string; help?: string }) {
  return <span className="flex min-w-0 items-center gap-1"><label htmlFor={htmlFor}>{label}</label>{help ? <ContextHelp label={label} text={help} align="left" className="lg:-my-1.5" /> : null}</span>;
}
