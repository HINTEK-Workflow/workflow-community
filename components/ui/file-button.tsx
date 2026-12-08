"use client"

import * as React from "react"

import { Button } from "@/components/ui/button"

type FileButtonProps = Omit<React.ComponentProps<typeof Button>, "onClick" | "type" | "asChild"> & {
  /** The `accept` of the hidden file input. */
  accept: string
  /** Called with the chosen files (one, or several with `multiple`); the input is cleared so the same file can be chosen again. */
  onFiles: (files: File[]) => void
  multiple?: boolean
  /** `data-testid` of the hidden input (browser tests set files on it). */
  inputTestId?: string
  /** Accessible name of the hidden input, when it differs from the button's text. */
  inputLabel?: string
}

/**
 * The one file-picker button: an ordinary `Button` (outline by default: icon inline left, `--control-h`, no wrapping, focus ring,
 * disabled state) that opens a hidden `<input type="file">`. The button is a real <button>, so Enter and Space work. Use it instead of
 * a hand-styled `<label>` + `<span>` (those stacked the icon above the text in narrow places, 2026-12-07).
 */
function FileButton({ accept, onFiles, multiple, inputTestId, inputLabel, variant = "outline", disabled, children, ...props }: FileButtonProps) {
  const input = React.useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        tabIndex={-1}
        aria-hidden={inputLabel ? undefined : "true"}
        aria-label={inputLabel}
        disabled={disabled}
        data-testid={inputTestId}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          event.target.value = ""
          if (files.length) onFiles(files)
        }}
      />
      <Button type="button" variant={variant} disabled={disabled} onClick={() => input.current?.click()} {...props}>
        {children}
      </Button>
    </>
  )
}

export { FileButton }
