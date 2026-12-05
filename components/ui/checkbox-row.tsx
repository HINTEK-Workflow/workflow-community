"use client";

import * as React from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { CHECKBOX_TEXT_SIZES, checkboxOffsetFor, type CheckboxTextSize } from "@/lib/ui/checkbox-offset";
import { cn } from "@/lib/utils";

type CheckboxRowProps = Omit<React.ComponentProps<typeof Checkbox>, "className" | "children"> & {
  /** The text beside the box; it may wrap, the box stays on its first line. */
  label: React.ReactNode;
  /** An optional explanation under the text, muted (and the box's aria-describedby). */
  description?: React.ReactNode;
  /** The row's text size; the box's offset follows it (lib/ui/checkbox-offset.ts). Default text-sm. */
  textSize?: CheckboxTextSize;
  /** `card`: the row in a rounded frame, as the terms on Skapa konto. */
  variant?: "plain" | "card";
  /** A 20 px box (size-5) for lists of people or steps tapped in the field; the offset follows. */
  large?: boolean;
  /** Classes for the row (the label element). */
  className?: string;
  checkboxClassName?: string;
  labelClassName?: string;
  descriptionClassName?: string;
  /** data-testid on the row itself (the box's own goes as `data-testid`). */
  rowTestId?: string;
  /** Other attributes for the row (title, data-*). */
  rowProps?: Omit<React.ComponentProps<"label">, "className" | "children"> & { [data: `data-${string}`]: string | undefined };
  /** Anything after the text that is not part of the box's name (a badge, a time to the right). */
  after?: React.ReactNode;
};

/**
 * Kryssruta med text (2026-12-03): the one pattern for a tick box beside its text. The whole row is the label
 * (click anywhere on it), the focus ring is the box's own, and the box is moved down so that its middle meets the
 * optical middle of the FIRST text line (3 px for text-sm, 1 px for text-xs, 5 px for text-base; see
 * lib/ui/checkbox-offset.ts). Longer text wraps beside the box. In a taller row (min-h-11 for touch) box and text are
 * centred together. The box's name is the text (or its own aria-label), the explanation describes it.
 */
export function CheckboxRow({ label, description, textSize = "sm", variant = "plain", large = false, className, checkboxClassName, labelClassName, descriptionClassName, rowTestId, rowProps, after, style, ...checkbox }: CheckboxRowProps) {
  const reactId = React.useId();
  const id = checkbox.id ?? reactId;
  const labelId = `${id}-label`;
  const descriptionId = `${id}-help`;
  const named = checkbox["aria-label"] !== undefined || checkbox["aria-labelledby"] !== undefined;
  return <label {...rowProps} className={cn(
    "flex min-w-0 cursor-pointer items-center gap-2.5",
    CHECKBOX_TEXT_SIZES[textSize].className,
    variant === "card" && "rounded-lg border p-3",
    checkbox.disabled && "cursor-not-allowed",
    className,
  )} data-slot="checkbox-row" data-testid={rowTestId}>
    <span className="flex min-w-0 flex-1 items-start gap-2.5">
      <Checkbox {...checkbox} className={cn(large && "size-5", checkboxClassName)} style={{ ...style, marginTop: checkboxOffsetFor(textSize, large ? 20 : 16) }}
        aria-labelledby={named ? checkbox["aria-labelledby"] : labelId}
        aria-describedby={checkbox["aria-describedby"] ?? (description ? descriptionId : undefined)} />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span id={labelId} className={labelClassName}>{label}</span>
        {description ? <span id={descriptionId} className={cn("text-muted-foreground", descriptionClassName)}>{description}</span> : null}
      </span>
    </span>
    {after}
  </label>;
}
