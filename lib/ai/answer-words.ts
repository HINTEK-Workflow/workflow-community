/**
 * Svarets ord (2026-12-23: "propose_quote behöver ett projekt", "Källa: source-7"). The model is told never to write a tool's
 * or a field's internal name, but what it is told is not a guarantee. Here the finished answer is cleaned by the server before
 * anyone reads it: a tool's name becomes the tool's own title in Workflow's words, and a source key is taken away (the sources are
 * shown as links under the answer). Pure; nothing else in the text is touched.
 */
import { TOOL_CATALOG } from "@/lib/tools/catalog";

/** A catalog tool or one of the chat's own tools, written as code: lower-case words joined by underscores, starting with a verb the tools use. */
const TOOL_NAME = /`?\b(?:propose|get|list|create|update|delete|search|count|find|report|add|cancel|restore|start|stop|set|run|save|test|correct|activate|postpone|withdraw|return|resolve|reopen|mark|new|receive|order|link|move|pause|resume)_[a-z]+(?:_[a-z]+)*\b`?/g;
const OWN_TOOLS: Readonly<Record<string, string>> = {
  propose_work_order: "förslaget om en arbetsorder", propose_work_order_fill: "förslaget om ifyllnad", propose_time_entry: "förslaget om en tidpost", propose_planning: "planeringsförslaget",
  propose_quote: "offertförslaget", propose_risk_hazards: "förslaget om faror", propose_place_nameplate: "förslaget om märkskylten", propose_post_draft: "utkastet till inlägg",
  propose_agent_mission: "förslaget om ett uppdrag", propose_action: "förslaget", propose_card: "kortet", propose_memory: "minnesförslaget", propose_colleague_notice: "förslaget om en notis",
  find_tools: "verktygssökningen", search_web: "webbsökningen", search_my_conversations: "sökningen i tidigare samtal",
};
/** A source key the model wrote into the text, with the word and the brackets around it: "(source-7)", "Källa: source-7, source-8". */
const SOURCE_KEYS = /[ \t]*[\[(]?(?:(?:källa|källor|source|sources)\s*:?\s*)?source-\d{1,2}(?:\s*(?:,|;|och|&)\s*source-\d{1,2})*[\])]?/gi;

export function plainAnswer(text: string): string {
  const named = text.replace(TOOL_NAME, (match) => {
    const name = match.replace(/`/g, "");
    const title = OWN_TOOLS[name] ?? (TOOL_CATALOG as Record<string, { title: string } | undefined>)[name]?.title.toLocaleLowerCase("sv");
    // Only what really is a tool; any other word with an underscore is left as the model wrote it.
    return title ?? match;
  });
  return named.replace(SOURCE_KEYS, "").replace(/[ \t]+([.,;:!?])/g, "$1").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
