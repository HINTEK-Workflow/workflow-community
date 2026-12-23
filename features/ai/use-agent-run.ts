"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { plural } from "@/lib/plural";
import { runEnded } from "@/lib/agent-runs/model";
import { mergeRun, moreStepsWait, runPollMs, type FollowedRun } from "@/lib/agent-runs/panel";
import type { RunActionName } from "@/lib/agent-runs/requests";
import type { RunView } from "@/lib/agent-runs/store";

/**
 * The chat follows a run (HINTEGO ai som agent, steg 1 och 2, 2026-12-13; docs/agent-design.md avsnitt 4): it asks the server with a
 * cursor – every 1.5 seconds while the run works and the chat is in sight, every ten seconds while the run waits for the person,
 * and not at all while the browser tab is hidden or the chat is closed (lib/agent-runs/panel.ts). Everything is read from the
 * server, so a reload, another device and a closed tab all come back to the same run. The person's own actions (Stoppa, an answer,
 * Fortsätt, Avsluta, Godkänn alla) go through here too; a refusal is shown in the server's own words.
 */
export type RunBusy = RunActionName | "approve-all" | null;

const RUNS = "/api/ai/runs";
const NOT_NOW = "Det gick inte just nu.";
/** The run before the server's first answer: it stands under the message at once, waiting for its turn. */
const started = (id: string, conversationId: string, startMessageId: string | null, status: string): FollowedRun => ({
  id, conversationId, startMessageId, status, goal: "", plan: null, waitingFor: null, chargedCredits: 0, creditCap: null, left: { toolCalls: 0, activeMs: 0, credits: null },
  draftText: null, message: null, doing: null, stopRequested: false, events: [], lastSeq: 0, messages: [], createdAt: new Date().toISOString(), finishedAt: null,
});

export function useAgentRun({ open, onRun }: { /** The chat is open. */ open: boolean;
  /** Told each time the server has answered about the run, with the run as it was before (null: the first answer about it). */
  onRun?: (next: FollowedRun, previous: FollowedRun | null) => void }) {
  const [run, setRun] = useState<FollowedRun | null>(null);
  const [busy, setBusy] = useState<RunBusy>(null);
  const [problem, setProblem] = useState("");
  const [tabHidden, setTabHidden] = useState(false);
  const current = useRef<FollowedRun | null>(null);
  /** Which run the panel follows, counted: an answer about a run it has left is dropped. */
  const following = useRef(0);
  const asking = useRef<number | null>(null);
  const inFlight = useRef<Promise<void>>(Promise.resolve());

  const told = useRef(onRun);
  useEffect(() => { told.current = onRun; }, [onRun]);

  const take = useCallback((answer: RunView, options?: { withoutSteps?: boolean }) => {
    const previous = current.current;
    const next = mergeRun(previous, answer, options);
    current.current = next;
    setRun(next);
    told.current?.(next, previous?.id === next.id ? previous : null);
  }, []);

  /**
   * Asks for the steps after the cursor; again at once while the server has more than one answer holds. One question at a time: a
   * second call while one is in the air gets that one's promise.
   */
  const read = useCallback((): Promise<void> => {
    const turn = following.current;
    if (!current.current) return Promise.resolve();
    if (asking.current === turn) return inFlight.current;
    asking.current = turn;
    inFlight.current = (async () => {
      try {
        for (let round = 0; round < 20; round += 1) {
          const followed = current.current;
          if (!followed || turn !== following.current) return;
          const response = await fetch(`${RUNS}?id=${encodeURIComponent(followed.id)}&after=${followed.lastSeq}`, { cache: "no-store" });
          if (turn !== following.current) return;
          if (response.status === 404) { current.current = null; setRun(null); return; }
          if (!response.ok) return;
          const answer = ((await response.json()) as { run: RunView }).run;
          if (turn !== following.current) return;
          take(answer);
          if (!moreStepsWait(answer)) return;
        }
      } catch { /* the next question tries again */ } finally { if (asking.current === turn) asking.current = null; }
    })();
    return inFlight.current;
  }, [take]);

  const clear = useCallback(() => {
    following.current += 1;
    current.current = null;
    setRun(null); setProblem(""); setBusy(null);
  }, []);

  /** The chat's answer named a run: follow it. The same run again (a message to a run that works) is only read anew. */
  const follow = useCallback((next: { id: string; status: string }, conversationId: string, startMessageId: string | null) => {
    if (current.current?.id !== next.id) {
      following.current += 1;
      current.current = started(next.id, conversationId, startMessageId, next.status);
      setRun(current.current); setProblem("");
    }
    void read();
  }, [read]);

  /** A conversation is opened: its run that is not ended, if it has one. */
  const lookup = useCallback(async (conversationId: string) => {
    clear();
    const turn = following.current;
    try {
      const response = await fetch(`${RUNS}?conversation=${encodeURIComponent(conversationId)}&after=0`, { cache: "no-store" });
      if (!response.ok || turn !== following.current) return;
      const answer = ((await response.json()) as { run: RunView | null }).run;
      if (!answer || turn !== following.current) return;
      take(answer);
      if (moreStepsWait(answer)) void read();
    } catch { /* a conversation without its run is still a conversation */ }
  }, [clear, read, take]);

  useEffect(() => {
    const update = () => setTabHidden(document.visibilityState === "hidden");
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  const runId = run?.id ?? null;
  const pollMs = run ? runPollMs({ status: run.status, panelOpen: open, tabHidden }) : null;
  useEffect(() => {
    if (pollMs === null || !runId) return;
    const timer = window.setInterval(() => void read(), pollMs);
    return () => window.clearInterval(timer);
  }, [pollMs, runId, read]);
  // Back in sight: ask at once, not after the next interval.
  useEffect(() => {
    if (open && !tabHidden && current.current && !runEnded(current.current.status)) void read();
  }, [open, tabHidden, read]);

  /** Stoppa, an answer to the run's question, Fortsätt or Avsluta. True when the server did it. */
  const act = useCallback(async (action: RunActionName, text?: string): Promise<boolean> => {
    const followed = current.current;
    if (!followed) return false;
    const turn = following.current;
    setBusy(action); setProblem("");
    try {
      const response = await fetch(RUNS, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: followed.id, action, ...(action === "answer" ? { text } : {}) }) });
      const answer = (await response.json().catch(() => ({}))) as { run?: RunView; error?: string };
      if (turn !== following.current) return false;
      if (!response.ok || !answer.run) { setProblem(answer.error || NOT_NOW); void read(); return false; }
      take(answer.run, { withoutSteps: true });
      void read();
      return true;
    } catch {
      setProblem(NOT_NOW);
      return false;
    } finally { setBusy(null); }
  }, [read, take]);

  /** Godkänn alla: the server approves the run's waiting proposals one at a time, as the person. Done when the run is read anew. */
  const approveAll = useCallback(async () => {
    const followed = current.current;
    if (!followed) return;
    const turn = following.current;
    setBusy("approve-all"); setProblem("");
    try {
      const response = await fetch("/api/ai/proposals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "apply-all", runId: followed.id }) });
      const answer = (await response.json().catch(() => ({}))) as { failed?: number; error?: string };
      if (turn !== following.current) return;
      if (!response.ok) setProblem(answer.error || NOT_NOW);
      else if (answer.failed) setProblem(`${plural(answer.failed, "förslag", "förslag")} gick inte att godkänna. Klicka på Godkänn på kortet för att se varför.`);
      // The first may be a question that was in the air before the proposals were approved; the second is asked after.
      await read();
      await read();
    } catch {
      setProblem(NOT_NOW);
    } finally { setBusy(null); }
  }, [read]);

  return { run, busy, problem, follow, lookup, clear, read, act, approveAll };
}
