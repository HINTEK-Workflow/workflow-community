import { chatProposalSummary } from "@/lib/ai/chat-proposals";
import { toolTitle } from "@/lib/agents/tool-policy";

/**
 * Konversationens anteckningar (#69, beslut 2026-12-11, steg 2). The model used to see nothing of what happened to its proposals:
 * Godkänn, Avvisa and Ångra were known only to the card. Now each answer in the conversation the model gets carries short notes by
 * the server – what the person did with the answer's proposals, and the id and link of what Godkänn created – so the next turn
 * knows what exists ("lägg en plan på den" needs no new search). The records an answer's tools found go along as ids (refs), also
 * those the answer did not cite. Notes are read from the proposals themselves each turn; nothing new is stored for them.
 *
 * Pure: rows in, notes out.
 */
type Row = Record<string, unknown>;
export type NoteRef = { type: string; id: string };
export type ProposalNoteRow = { kind: string; status: string; payload: unknown; result: unknown; proposedByMessageId: string | null };

const NOTE_MAX = 400;
const ID = /^[A-Za-z0-9_-]{1,100}$/;
const cut = (text: string, max = NOTE_MAX) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const row = (value: unknown): Row => (value && typeof value === "object" && !Array.isArray(value) ? value as Row : {});

/** What one Godkänn made, as the fields the different kinds of proposal keep in their result. */
const RESULT_IDS: [string, string][] = [["taskId", "TASK"], ["quoteId", "QUOTE"], ["placeId", "PLACE"], ["missionId", "AGENT_MISSION"], ["postId", "POST"], ["entryId", "TIME_ENTRY"], ["templateId", "FORM_TEMPLATE"]];

function madeBy(tool: string, created: Row, url: unknown): { text: string; refs: NoteRef[] } {
  const id = typeof created.id === "string" && ID.test(created.id) ? created.id : "";
  const link = typeof url === "string" && url ? `, länk ${url}` : "";
  return { text: `${toolTitle(tool)} (${tool})${id ? `: id ${id}` : ""}${link}`, refs: id ? [{ type: tool, id }] : [] };
}

/** The steps of a card as the model is told them: each step's outcome, with the id and link of what it made. */
function cardNote(payload: Row, result: Row): { text: string; refs: NoteRef[] } {
  const steps = Array.isArray(payload.steps) ? payload.steps as Row[] : [];
  const done = Array.isArray(result.steps) ? result.steps as Row[] : [];
  const refs: NoteRef[] = [];
  // Keep the plan and its actual parent together even if long links push the last step out of the note.
  const targets: string[] = [];
  const lines = steps.map((step, index) => {
    const outcome = row(done[index]);
    const tool = String(step.tool ?? "");
    if (outcome.status === "done") {
      const made = madeBy(tool, row(outcome.created), outcome.url);
      refs.push(...made.refs);
      const partId = row(outcome.input).partId;
      const planId = made.refs[0]?.id;
      if (tool === "create_maintenance_plan" && planId && typeof partId === "string" && ID.test(partId))
        targets.push(`planId ${planId} på partId ${partId}`);
      return `steg ${index + 1} klart – ${made.text}`;
    }
    if (outcome.status === "failed") return `steg ${index + 1} (${toolTitle(tool)}) gick inte: ${String(outcome.message ?? "").slice(0, 160)}`;
    if (outcome.status === "undone") return `steg ${index + 1} (${toolTitle(tool)}) ångrat`;
    return `steg ${index + 1} (${toolTitle(tool)}) inte gjort`;
  });
  if (typeof result.verification === "string" && result.verification) targets.push(result.verification);
  const photo = row(result.photo);
  if (photo.saved === true) lines.push(row(payload.photo).existingPartId ? "bilden är sparad på den befintliga delen" : `bilden är sparad på det som steg ${String(photo.step)} skapade`);
  return { text: [...targets, ...lines].join("; "), refs };
}

/** One proposal as a note for the model: what it was and what the person did with it. Null for what is no longer of interest. */
export function proposalNote(proposal: ProposalNoteRow): { text: string; refs: NoteRef[] } | null {
  const payload = row(proposal.payload);
  const result = row(proposal.result);
  const what = proposal.kind === "CARD" ? `Kortet ”${String(payload.title ?? "")}” med ${Array.isArray(payload.steps) ? payload.steps.length : 0} steg` : `Förslaget ${chatProposalSummary(proposal.kind, payload).replace(/\.$/, "")}`;
  if (proposal.status === "PENDING" || proposal.status === "ACCEPTED") return { text: cut(`${what} väntar på personens Godkänn. Inget är sparat.`), refs: [] };
  if (proposal.status === "REJECTED") return { text: cut(`Personen avvisade: ${what}. Inget sparades.`), refs: [] };
  // Tillåt alltid (steg 3): carried out without Godkänn, because the person has chosen so for that kind of change.
  const always = result.always === true;
  if (proposal.status === "UNDONE") return { text: cut(`${always ? "Utfört under Tillåt alltid, och personen ångrade sedan" : "Personen godkände och ångrade sedan"}: ${what}. Det som skapades är borttaget.`), refs: [] };
  if (proposal.status !== "APPLIED") return null;
  const by = always ? "Utfört under Tillåt alltid" : "Personen godkände";
  if (proposal.kind === "CARD") {
    const card = cardNote(payload, result);
    const stopped = typeof result.failedAt === "number";
    return { text: cut(`${by}: ${what}. ${stopped ? "Kortet stannade – " : ""}${card.text}.`, 900), refs: card.refs };
  }
  // A change in another system whose answer never came: never told as done, and not proposed again before the person has looked.
  if (result.unclear === true) return { text: cut(`${by}: ${what}. Det är oklart om ändringen blev gjord i det andra systemet. Föreslå den inte igen förrän personen har kontrollerat där.`), refs: [] };
  if (proposal.kind === "ACTION") {
    const made = madeBy(String(payload.tool ?? result.tool ?? ""), row(result.created), result.url);
    return { text: cut(`${by}: ${what}. Gjort – ${made.text}.`), refs: made.refs };
  }
  const refs = RESULT_IDS.flatMap(([key, type]) => typeof result[key] === "string" && ID.test(String(result[key])) ? [{ type, id: String(result[key]) }] : []);
  const link = typeof result.url === "string" && result.url ? ` Länk ${result.url}.` : "";
  return { text: cut(`${by}: ${what}. Sparat${refs.length ? ` – ${refs.map((ref) => `${ref.type} id ${ref.id}`).join(", ")}` : ""}.${link}`), refs };
}

const NOTES_PER_MESSAGE = 3;
/** The notes per answer (by the id of the message that proposed), and every id Godkänn created in the conversation. */
export function conversationNotes(proposals: readonly ProposalNoteRow[]): { byMessage: Map<string, string[]>; createdIds: string[] } {
  const byMessage = new Map<string, string[]>();
  const createdIds = new Set<string>();
  for (const proposal of proposals) {
    const note = proposalNote(proposal);
    if (!note || !proposal.proposedByMessageId) continue;
    const list = byMessage.get(proposal.proposedByMessageId) ?? [];
    if (list.length < NOTES_PER_MESSAGE) list.push(note.text);
    byMessage.set(proposal.proposedByMessageId, list);
    for (const ref of note.refs) createdIds.add(ref.id);
  }
  return { byMessage, createdIds: [...createdIds] };
}

// ---------- Verktygens fynd ----------
/** How many of the records an answer's tools found are kept with the answer, beyond the ones it cited. */
export const FOUND_MAX = 6;
type Citation = { resourceType: string; resourceId: string };
export type FoundSource = { resourceType: string; resourceId: string; found: true };

/**
 * What is saved with an answer: its citations as before (shown as links), then the records its tools found but the answer did not
 * cite – only their kind and id, marked `found`, never a name or a text. They are never shown; the kind and id go with the
 * conversation on the next turn.
 */
export function withFoundSources<T extends Citation>(cited: readonly T[], found: Iterable<Citation>, max = FOUND_MAX): (T | FoundSource)[] {
  const seen = new Set(cited.map((item) => `${item.resourceType}:${item.resourceId}`));
  const extra: FoundSource[] = [];
  for (const item of found) {
    const key = `${item.resourceType}:${item.resourceId}`;
    // A web page is shown as a link or not at all (#69); it is no record the next turn could fetch.
    if (item.resourceType === "WEB" || seen.has(key) || extra.length >= max) continue;
    seen.add(key);
    extra.push({ resourceType: item.resourceType, resourceId: item.resourceId, found: true });
  }
  return [...cited, ...extra];
}

/** The citations the person is shown: without the records that are only kept for the next turn. */
export function shownCitations(citations: unknown): unknown[] {
  return Array.isArray(citations) ? citations.filter((item) => !(item && typeof item === "object" && (item as Row).found === true)) : [];
}
