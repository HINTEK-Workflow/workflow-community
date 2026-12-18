"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { Modal } from "@/features/kfid/ui";

const OwnAiHelp = dynamic(() => import("./own-ai-help").then((module) => module.OwnAiHelp));
const AiRulesHelp = dynamic(() => import("./ai-rules-help").then((module) => module.AiRulesHelp));

/**
 * A page of Hjälp read where the question comes up, in a dialog over the page (2026-12-14: nothing in Inställningar leads
 * away from the menu). The same component as under Hjälp, read when it is opened.
 */
export function HelpInDialog({ topic, title, children, testId }: { topic: "own-ai" | "rules"; title: string; children: React.ReactNode; testId?: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="text-left text-primary underline underline-offset-4" onClick={() => setOpen(true)} data-testid={testId}>{children}</button>
    <Modal open={open} onOpenChange={setOpen} title={title} wide>{open ? topic === "own-ai" ? <OwnAiHelp /> : <AiRulesHelp /> : null}</Modal>
  </>;
}
