/**
 * Flerstegskortet (#69, beslut 2026-12-11; ärende #71, 2026-12-14): the check of a card's steps before it is saved, on its own so it
 * can be tested without a database. Every step is checked as a propose_action would be – the block list, the tool's own input, ids
 * only the server has read – and a reference may only point at an earlier step that creates something. All problems are told at once,
 * with the fields of the tools they concern, so one correction is enough. Nothing is run here.
 */
import { agentToolAllowed, toolTitle } from "@/lib/agents/tool-policy";
import { cardRefOf, cardStepIds, cardStepRefs, intervalText, isPlanTool, planIntervalSource, planWordingProblem, AI_INTERVAL_NOTE } from "@/lib/ai/chat-card";
import { checkProposalInput, CORRECT_AND_GO_ON, toolFieldGuide, type ProposalFacts } from "@/lib/ai/proposal-input";
import { TOOL_CATALOG } from "@/lib/tools/catalog";
import { actionLines, fieldLabel, type ActionLine } from "@/lib/tools/field-labels";

type Row = Record<string, unknown>;

/** Where a card's step hangs on an earlier step, in the card's own words. */
const REF_LABEL: Record<string, string> = { placeId: "Plats", parentId: "Sitter i", partId: "Maskin eller del", workOrderId: "Arbetsorder", customerId: "Kund", projectId: "Projekt", taskId: "Arbetsorder" };

/**
 * A plan's interval in the card's words ("Intervall: var 6:e månad" instead of a number and a unit code), and – when the person
 * never named it – marked as Workflow AI's own proposal (beslut 2026-12-11, punkt 6; the server decides, not the model).
 */
export function planStepExtras(tool: string, input: Row, lines: ActionLine[], userTexts: readonly string[]): { lines: ActionLine[]; aiInterval?: { every: number; unit: string; text: string; note: string } } {
  if (!isPlanTool(tool) || input.every === undefined || input.unit === undefined) return { lines };
  const text = intervalText(input.every, input.unit);
  if (!text) return { lines };
  const rest = lines.filter((line) => line.label !== fieldLabel("every") && line.label !== fieldLabel("unit"));
  const shown = [...rest.slice(0, 1), { label: "Intervall", to: text }, ...rest.slice(1)];
  return planIntervalSource(userTexts, input) === "ai" ? { lines: shown, aiInterval: { every: Number(input.every), unit: String(input.unit), text, note: AI_INTERVAL_NOTE } } : { lines: shown };
}

export type CardPhoto = { step: number };
export type CheckedCard = { ok: true; payload: { title: string; steps: Row[]; photo?: CardPhoto } } | { ok: false; error: string };

/** The two kinds of record a photo can go on: the machine or part the card creates. */
const PHOTO_TOOL = "create_maintenance_part";

/**
 * The card as it is saved, or everything that is wrong with it. `known`: whether the server has read the id in the person's session.
 * `photoAvailable`: the person's photo is still there to save on Godkänn (this question's, or an earlier one in the assignment).
 */
export function checkCard(card: { title: string; steps: readonly { tool: string; input: string }[]; photoOnStep?: number | null }, options: ProposalFacts & { known: (id: string) => boolean; photoAvailable?: boolean }): CheckedCard {
  const problems: string[] = [];
  const guides = new Set<string>();
  const shapes: ({ tool: string; effect: string; input: Row } | null)[] = card.steps.map((step, index) => {
    const at = `Steg ${index + 1}`;
    const allowed = agentToolAllowed(step.tool);
    if (!allowed.ok) { problems.push(`${at}: ${allowed.reason}`); return null; }
    const definition = TOOL_CATALOG[step.tool as keyof typeof TOOL_CATALOG];
    if (definition.effect === "read") { problems.push(`${at}: läsverktyg används direkt, inte som steg i ett kort.`); return null; }
    if (definition.effect === "delete") { problems.push(`${at}: ett kort tar aldrig bort något. Föreslå det för sig med propose_action.`); return null; }
    const checked = checkProposalInput(step.tool, step.input, options);
    if (!checked.ok) { problems.push(`${at} (${toolTitle(step.tool)}): ${checked.problems.join("; ")}.`); guides.add(toolFieldGuide(step.tool)); return null; }
    return { tool: step.tool, effect: definition.effect, input: checked.input };
  });
  // The references are read only among whole steps; a step that fails above is told there.
  const whole = shapes.every((shape) => shape !== null) ? shapes as { tool: string; effect: string; input: Row }[] : null;
  const steps: Row[] = [];
  if (whole) for (const [index, shape] of whole.entries()) {
    const refs = cardStepRefs(whole, index);
    if ("error" in refs) { problems.push(refs.error); continue; }
    if (!cardStepIds(shape.input).every(options.known)) { problems.push(`Steg ${index + 1}: använd bara id som du har hämtat med ett verktyg, eller @1, @2 … för det ett tidigare steg skapar.`); continue; }
    const wording = isPlanTool(shape.tool) ? planWordingProblem(shape.input) : null;
    if (wording) { problems.push(`Steg ${index + 1}: ${wording}`); continue; }
    const linked: ActionLine[] = Object.entries(refs.refs).map(([key, step]) => ({ label: REF_LABEL[key] ?? fieldLabel(key), to: `det som steg ${step} skapar` }));
    const extras = planStepExtras(shape.tool, shape.input, actionLines(shape.input, null), options.userTexts ?? []);
    steps.push({ tool: shape.tool, title: toolTitle(shape.tool), input: shape.input, refs: refs.refs, lines: [...extras.lines.slice(0, 1), ...linked, ...extras.lines.slice(1)], ...(extras.aiInterval ? { aiInterval: extras.aiInterval } : {}) });
  }
  // Bilden på maskinen (#69, punkt 5; #71): only while the person's photo is there, and only on a step that creates a machine or part.
  let photo: CardPhoto | null = null;
  if (card.photoOnStep) {
    if (!options.photoAvailable) problems.push("photoOnStep går bara när personen har bifogat en ny bild i det här uppdraget. Sätt photoOnStep till null.");
    else if (card.steps[card.photoOnStep - 1]?.tool !== PHOTO_TOOL) problems.push(`photoOnStep måste peka på ett steg som skapar en maskin eller del (${PHOTO_TOOL}).`);
    else photo = { step: card.photoOnStep };
  } else if (whole && options.photoAvailable) photo = photoStepFor(whole);
  if (problems.length) return { ok: false, error: [...problems.slice(0, 8), ...(guides.size ? [`Fält (* krävs): ${[...guides].join("; ")}.`] : []), CORRECT_AND_GO_ON].join(" ") };
  return { ok: true, payload: { title: card.title, steps, ...(photo ? { photo } : {}) } };
}

/**
 * The step the person's photo belongs to when the model left it out: the part the card's plan is on, else the only machine or part
 * the card creates. Null when it is not clear – the photo is then not offered. The person can always untick it on the card.
 */
export function photoStepFor(steps: readonly { tool: string; input: Row }[]): CardPhoto | null {
  const parts = steps.flatMap((step, index) => step.tool === PHOTO_TOOL ? [index + 1] : []);
  if (parts.length === 1) return { step: parts[0]! };
  const planned = [...new Set(steps.flatMap((step) => isPlanTool(step.tool) ? [cardRefOf(step.input.partId)] : []))].filter((step): step is number => step !== null && parts.includes(step));
  return planned.length === 1 ? { step: planned[0]! } : null;
}
