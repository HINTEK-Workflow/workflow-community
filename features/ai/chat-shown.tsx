"use client";

import Link from "next/link";
import { Blocks } from "lucide-react";
import type { Shown } from "@/lib/integrations/engine/shown";

/**
 * Svar från ett annat system, visat för personen bredvid HINTEGO ai:s svar (Del 1, 2026-12-19): the answer of one of the
 * company's connections as the server cut it down to the fields the connection declares, and a try of a draft's Kontrollera. The
 * person sees the content whether or not it may be sent to the AI provider; the card says which. It comes with the answer only and
 * is not saved with the conversation, so it is gone when the conversation is opened again.
 */
const cell = (value: string | number | boolean | undefined) => value === undefined ? "–" : typeof value === "boolean" ? (value ? "Ja" : "Nej") : String(value);

export function ChatShown({ items, onNavigate }: { items: Shown[]; onNavigate?: () => void }) {
  return <div className="mt-2 space-y-2 whitespace-normal" data-testid="assistant-shown">
    {items.map((item, index) => item.kind === "test"
      ? <p key={index} className="rounded-lg border bg-background px-3 py-2 text-xs leading-5" data-testid="assistant-shown-test">
        <span className="font-medium">{item.name}: </span>
        <span className={item.tried && !item.ok ? "text-danger" : undefined}>{item.message}</span>{" "}
        <Link href={item.href} onClick={onNavigate} className="text-primary underline-offset-2 hover:underline">Öppna Kopplingsbiblioteket</Link>
      </p>
      : <section key={index} className="rounded-lg border bg-background" aria-label={`${item.connector}: ${item.title}`} data-testid="assistant-shown-answer">
        <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b px-3 py-2 text-xs">
          <Blocks className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="font-medium">{item.connector}</span>
          <span className="text-muted-foreground">{item.title}</span>
        </header>
        {item.rows.length ? <div className="thin-scroll overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead><tr>{item.columns.map((column) => <th key={column.path} scope="col" className="whitespace-nowrap px-3 py-1.5 font-medium text-muted-foreground">{column.label}</th>)}</tr></thead>
            <tbody>{item.rows.map((row, at) => <tr key={at} className="border-t">
              {item.columns.map((column) => <td key={column.path} className="px-3 py-1.5 align-top [overflow-wrap:anywhere]">{cell(row[column.path])}</td>)}
            </tr>)}</tbody>
          </table>
        </div> : <p className="px-3 py-2 text-xs text-muted-foreground">Svaret hade inga rader.</p>}
        <p className="border-t px-3 py-1.5 text-xs leading-4 text-muted-foreground">
          {item.more ? `Visar ${item.rows.length} av ${item.rows.length + item.more} rader. ` : ""}
          Hämtat från det andra systemet just nu. Sparas inte i samtalet.{" "}
          {item.shared ? "Innehållet skickades också till AI-leverantören." : "Innehållet skickades inte till AI-leverantören."}
        </p>
      </section>)}
  </div>;
}
