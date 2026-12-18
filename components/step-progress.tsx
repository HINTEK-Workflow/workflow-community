"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The progress line at the top of a window with steps (2026-12-16, first Nytt projekt): numbered circles joined by a
 * line, the current step marked, the steps already passed ticked. A step already passed can be clicked to go back to it
 * (as Tillbaka, nothing is lost); a later step only through the window's own Nästa, so its checks hold (`free`: any step). The line has a
 * fixed height, and the window around it keeps one size through all its steps. Buttons: `DialogActions` with `back`.
 */
export function StepProgress({ steps, current, onStep, free = false, label = "Steg", testId = "step-progress" }: {
  steps: readonly string[];
  /** The step shown now, from 0. */
  current: number;
  /** Go back to a step already passed. */
  onStep?: (index: number) => void;
  /** Every step can be opened from the line, not only those passed (a record being changed: nothing in it is unchecked). */
  free?: boolean;
  label?: string;
  testId?: string;
}) {
  if (steps.length < 2) return null;
  return <ol className="grid" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label={label} data-testid={testId} data-step={current + 1}>
    {steps.map((name, index) => {
      const done = index < current;
      const now = index === current;
      return <li key={name} className="relative" data-state={now ? "current" : done ? "done" : "todo"}>
        {/* The line to the next step, behind the circles that cover its ends. */}
        {index < steps.length - 1 ? <span aria-hidden="true" className={cn("absolute left-1/2 top-3.5 h-0.5 w-full -translate-y-1/2", done ? "bg-primary/70" : "bg-border")} /> : null}
        <button type="button" disabled={now || (!done && !free) || !onStep} onClick={() => onStep?.(index)} aria-current={now ? "step" : undefined}
          aria-label={`Steg ${index + 1} av ${steps.length}: ${name}${done ? " – klart" : ""}`}
          className="relative flex w-full flex-col items-center gap-1 rounded-md py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default">
          <span aria-hidden="true" className={cn("flex size-7 items-center justify-center rounded-full border-2 text-xs font-semibold",
            now ? "border-primary bg-primary text-primary-foreground" : done ? "border-primary bg-card text-primary" : "border-border bg-card text-muted-foreground")}>
            {done ? <Check className="size-3.5" /> : index + 1}
          </span>
          <span className={cn("max-w-full truncate text-xs leading-tight", now ? "font-semibold text-foreground" : "text-muted-foreground")}>{name}</span>
        </button>
      </li>;
    })}
  </ol>;
}
