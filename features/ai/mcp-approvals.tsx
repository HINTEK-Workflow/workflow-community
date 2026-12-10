"use client";

import { useEffect } from "react";
import { ChatProposalCards, type ChatProposal } from "@/features/ai/chat-proposals";
import { publishChatOffer, withdrawChatOffer, type ChatOffer } from "@/features/ai/chat-offers";
import { MCP_APPROVAL_PARAM, MCP_APPROVAL_VALUE } from "@/lib/mcp/approval-link";
import { OPEN_ASSISTANT_EVENT } from "@/lib/workflow/shell-events";

/**
 * Väntar på Godkänn (#62 etapp 6, 2026-12-09): what the person's own AI app proposed over MCP waits in the Workflow AI chat among
 * the offers, with the same card as the chat's own proposals (Godkänn, Avvisa, and after Godkänn Öppna and Ångra). Workflow AI's
 * button gets its dot while one waits unseen. The link the AI app gives (/?godkann=mcp) opens the chat. Nothing new on the pages:
 * the shared offers and the shared card.
 */
type McpProposal = ChatProposal & { createdAt: string; payload: { title?: string; source?: string } };

const OFFER = "mcp-approval:";
/** How often a page that is open and seen asks again; also when the window gets focus back. */
const POLL_MS = 120_000;

function offerOf(proposal: McpProposal): ChatOffer {
  const payload = proposal.payload ?? {};
  return {
    id: `${OFFER}${proposal.id}`, agentId: "mcp", priority: 2,
    title: `${proposal.status === "PENDING" ? "Väntar på Godkänn" : "Från din AI-app"}: ${payload.title ?? "Ändring i Workflow"}`,
    text: `${payload.source ?? "Din egen AI-app"} vill göra det här via MCP. Inget ändras förrän du trycker Godkänn.`,
    // A new status from the server draws the card anew, so it shows what was decided (and Öppna and Ångra after Godkänn).
    node: <ChatProposalCards key={proposal.status} proposals={[proposal]} />,
  };
}

/** Reads the person's MCP proposals and keeps them among the chat's offers while the app is open. */
export function useMcpApprovalOffers(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let timer = 0;
    /** The offers shown, with the status they were shown with (a decision made elsewhere updates the heading). */
    const shown = new Map<string, string>();
    let wantsOpen = false;
    try { wantsOpen = new URL(window.location.href).searchParams.get(MCP_APPROVAL_PARAM) === MCP_APPROVAL_VALUE; } catch { wantsOpen = false; }
    /** False when there is nothing to ask for again (no MCP here, or not signed in). */
    const load = async () => {
      let data: { enabled?: boolean; proposals?: McpProposal[] } | null = null;
      try {
        const response = await fetch("/api/mcp/proposals", { cache: "no-store" });
        if (!response.ok) return false;
        data = await response.json();
      } catch { return true; }
      if (!active || !data) return false;
      const proposals = data.proposals ?? [];
      const now = new Set(proposals.map((item) => item.id));
      for (const id of [...shown.keys()]) if (!now.has(id)) { withdrawChatOffer(`${OFFER}${id}`); shown.delete(id); }
      for (const proposal of proposals) if (shown.get(proposal.id) !== proposal.status) { shown.set(proposal.id, proposal.status); publishChatOffer(offerOf(proposal)); }
      if (wantsOpen) {
        // The link from the AI app: open the chat once, and take the word out of the address so a reload does not open it again.
        wantsOpen = false;
        window.dispatchEvent(new Event(OPEN_ASSISTANT_EVENT));
        try { const url = new URL(window.location.href); url.searchParams.delete(MCP_APPROVAL_PARAM); window.history.replaceState(window.history.state, "", url); } catch { /* the address stays */ }
      }
      return Boolean(data.enabled) || proposals.length > 0;
    };
    let live = true;
    const tick = async () => {
      live = document.visibilityState === "hidden" ? live : await load();
      if (active && live) timer = window.setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    const onFocus = () => { if (live) void load(); };
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
      for (const id of shown.keys()) withdrawChatOffer(`${OFFER}${id}`);
    };
  }, [enabled]);
}
