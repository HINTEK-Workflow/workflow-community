import type { MissionTarget } from "./model";

/**
 * Agentkortets rad "Får göra utan att fråga" (ärende 62 etapp 3; utredningen 2.6): what a switched-on agent does on every run
 * without asking again, in plain words, so that Slå på is the owner's spoken permission. Everything else waits for Godkänn.
 * The same rules as the run (lib/agents/server.ts carryOut): a planned work order without a responsible, drafts, and publishing only
 * when the owner chose it – never on the first run and never with a sensitive text.
 */
export function withoutAskingText(target: Pick<MissionTarget, "kind" | "publish">): string {
  const send = "Skicka resultatet till dig och de mottagare du valt.";
  switch (target.kind) {
    case "report": return `${send} Den ändrar inget i Workflow.`;
    case "work_order": return `${send} Skapa en planerad arbetsorder utan ansvarig.`;
    case "post": return target.publish === "auto"
      ? `${send} Publicera inlägget. Första körningen och texter som nämner kunder, priser eller elsäkerhet sparas som utkast.`
      : `${send} Spara inlägget som utkast.`;
    case "news": return target.publish === "auto"
      ? `${send} Publicera den interna nyheten. Första körningen och känsliga texter sparas som utkast.`
      : `${send} Spara den interna nyheten som utkast.`;
    case "actions": return `${send} Varje ändring i Workflow väntar på att du väljer Godkänn.`;
  }
}
