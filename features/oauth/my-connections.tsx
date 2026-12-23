"use client";

import { useCallback, useState } from "react";
import { Bot, Unplug } from "lucide-react";
import { listMarksHead, MarkBox, MarkedButton, markFirst } from "@/components/list-marks";
import { Panel } from "@/features/kfid/ui";
import { api } from "@/features/kfid/api";
import { useConfirm } from "@/features/kfid/confirm";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { useLoadEffect } from "@/lib/use-load-effect";

type Connection = { id: string; app: string; redirectHost: string; scopes: string[]; createdAt: string; lastUsedAt: string | null };
const SCOPE: Record<string, string> = { "mcp:read": "Söka och läsa", "mcp:write": "Skapa och ändra", "mcp:invoices": "Skapa utkast till fakturaunderlag", "mcp:connectors": "Använda företagets kopplingar till andra system", "mcp:delete": "Ta bort och arkivera" };
const day = (value: string | null) => (value ? new Date(value).toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" }) : "");

/** The person's own apps connected to the MCP server (2026-10-02: everyone who can log in may use the MCP connection). */
export function MyAppConnections() {
  const [connections, setConnections] = useState<Connection[] | null>(null);
  const [confirm, confirmElement] = useConfirm();
  const load = useCallback(async () => {
    try { setConnections((await api<{ connections: Connection[] }>("/api/oauth/connections", { cache: "no-store" })).connections); }
    catch { setConnections([]); }
  }, []);
  useLoadEffect(load);
  const list = useListMarks({ items: connections ?? [], idOf: (item) => item.id, nameOf: (item) => item.app });
  const { marked } = list;
  const disconnectMarked = () => list.run({ confirm, noun: ["app", "appar"], done: ["bortkopplad", "bortkopplade"], after: load,
    question: marked.length === 1 ? { title: "Koppla från appen?", message: `”${marked[0]!.app}” slutar fungera direkt och måste godkännas igen för att ansluta på nytt.`, confirmLabel: "Koppla från", tone: "danger" }
      : { title: `Koppla från ${marked.length} appar?`, message: "Apparna slutar fungera direkt och måste godkännas igen för att ansluta på nytt.", list: markedNames(marked.map((item) => item.app)), confirmLabel: "Koppla från", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => api("/api/oauth/connections", { method: "POST", body: JSON.stringify({ id }) })) });
  const marksHead = listMarksHead({ marks: list.marks, testId: "my-app-connections", actions:
    <MarkedButton icon={Unplug} reason={marked.length ? null : markFirst("appar")} busy={list.busy} onClick={() => void disconnectMarked()} testId="my-app-connections-disconnect-marked">Koppla från</MarkedButton> });
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return <Panel title="Anslutna appar" collapsible foldKey="my-connections" count={connections?.length} description="AI-appar, till exempel ChatGPT, som du har gett åtkomst till Workflow. De arbetar med din behörighet och bara med det du har godkänt. Det de hämtar behandlas hos appens leverantör."
    icon={Bot}>
    <div className="space-y-3 text-sm" data-testid="my-app-connections">
      {connections?.length ? <div className="rounded-lg border">{marksHead}<ul className="divide-y">
        {connections.map((connection) => <li key={connection.id} className="flex items-center pr-3" data-testid="my-app-connection">
          <MarkBox marks={list.marks} id={connection.id} name={connection.app} />
          <div className="min-w-0 flex-1 py-2 pl-1">
            <p className="font-medium">{connection.app}{connection.redirectHost ? <span className="font-normal text-muted-foreground"> · {connection.redirectHost}</span> : null}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{connection.scopes.map((scope) => SCOPE[scope] ?? scope).join(" · ")} · godkänd {day(connection.createdAt)}{connection.lastUsedAt ? ` · senast använd ${day(connection.lastUsedAt)}` : ""}</p>
          </div>
        </li>)}
      </ul></div> : connections ? <p className="text-muted-foreground">Inga anslutna appar.</p> : <p className="text-muted-foreground">Hämtar…</p>}
      <p className="text-xs text-muted-foreground">Anslut en app genom att lägga till MCP-servern <code className="break-all rounded bg-muted px-1 py-0.5 font-mono">{origin}/api/mcp</code> i appen och logga in när den frågar.</p>
    </div>
    {confirmElement}
  </Panel>;
}
