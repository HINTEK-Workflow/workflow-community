/**
 * Samma uppdrag genom samtalet (ärende #71, 2026-12-14). A short reply – "Ja skapa allt det som saknas", "Årlig kontroll av
 * oljenivå" – goes on with the assignment the person has already given. Before, every message was judged on its own: the reply held no
 * work word, so the answer got fewer tool calls, less time and the small model, and the first message – with the place's name – was
 * cut to its first 160 characters. Here the rules find the assignment the message belongs to: the person's own messages from the
 * request on, until a proposal in the conversation is approved, rejected or undone. Only the person's own words count; an answer, a
 * record's text or a web page never starts an assignment. Pure: no database, no provider.
 */
import { imageMessageNote } from "@/lib/ai/chat-media";
import { multiRecordSetup, namesMachinery } from "@/lib/ai/chat-card";
import { ASSISTANT_CARD_MAX_TOOL_CALLS, ASSISTANT_WORK_MAX_TOOL_CALLS } from "@/lib/ai/chat-proposals";
import { asksForWork } from "@/lib/ai/tool-selection";

export type AssignmentMessage = { id?: string; role: string; content: string };
export type Assignment = {
  /** The person's own messages of the assignment, oldest first, the latest one last. */
  texts: string[];
  /** Their places in the messages given. */
  indexes: number[];
  /** The latest message goes on with an assignment given earlier; false: it is the request itself. */
  continues: boolean;
  /** One of the messages came with a photo. */
  photo: boolean;
};

const NOTE_START = imageMessageNote("").split(":")[0]!;
const NOTE = /\n?\[Bild: [^\]\n]*\]\s*$/;
export const hadPhoto = (content: string) => NOTE.test(content) && content.includes(NOTE_START);
export const withoutPhotoNote = (content: string) => content.replace(NOTE, "").trim();

const QUESTION_FIRST = /^\s*(vad|vilka|vilken|vilket|hur|när|var|vem|varför|finns|har|är|stämmer|visa|öppna|sök|hitta|lista|gå till)\b(?!\s*\d)/i;
const ASKS_TO_DO = /\b(kan|kunde|vill|skulle) du\b|\bhjälp mig\b/i;
const CANCEL = /^\s*(?:nej[, ]+)?(avbryt|strunta? i det|glöm det|avbryt (det|den|förslaget|förslagen|kortet)|ta bort (förslaget|förslagen|kortet))\s*[.!]*\s*$/i;
/** The person calls off what is going on ("avbryt", "glöm det"): the assignment ends, and a proposal that waits is closed (lib/api-handlers/ai-chat.ts). */
export const isCancel = (content: string) => CANCEL.test(withoutPhotoNote(content));
const SMALL_TALK = /^\s*(tack( så mycket)?|toppen|bra|hej|hallå|perfekt|nej( tack)?)\s*[.!]*\s*$/i;
/** A request that points back: it goes on with what was asked, also when it holds a work word of its own. */
const GOES_ON = /^\s*(ja|jo|japp|japp?en|ok|okej|gärna|precis|exakt|kör|gör det|fortsätt|och|men|nej)\b|(^|[^a-zåäö])(allt|allting|alltihop|resten|saknas|samma|också|även|i stället|istället|dem|dom|kortet|steget)(?![a-zåäö])/i;
const SHORT_REPLY_WORDS = 14;
const ANSWER_WORDS = 90;
const SUGGESTIONS = /\n?[ \t]*Förslag:[^\n]*\s*$/;

/** Whether a message goes on with the assignment before it, rather than asking something else or giving a new one. */
export function goesOn(content: string, lastAnswer = ""): boolean {
  const text = withoutPhotoNote(content);
  if (!text || SMALL_TALK.test(text) || CANCEL.test(text)) return false;
  if ((QUESTION_FIRST.test(text) || /\?\s*$/.test(text)) && !ASKS_TO_DO.test(text)) return false;
  if (asksForWork(text) && !GOES_ON.test(text)) return false;
  const words = text.split(/\s+/).length;
  if (words <= SHORT_REPLY_WORDS) return true;
  return words <= ANSWER_WORDS && /\?/.test(lastAnswer.replace(SUGGESTIONS, "").slice(-400));
}

/**
 * The assignment the latest message belongs to, or null when it asks for no work. `messages`: the conversation, oldest first, the
 * latest question last. `settled`: ids of answers whose proposal the person has approved, rejected or undone – the assignment ended there.
 */
export function openAssignment(messages: readonly AssignmentMessage[], settled: ReadonlySet<string> = new Set()): Assignment | null {
  const last = messages.length - 1;
  if (last < 0 || messages[last]!.role !== "USER") return null;
  let from = 0;
  messages.forEach((message, index) => { if (message.role === "ASSISTANT" && message.id && settled.has(message.id)) from = index + 1; });
  let indexes: number[] = [];
  let lastAnswer = "";
  let continues = false;
  for (let index = from; index <= last; index += 1) {
    const message = messages[index]!;
    if (message.role !== "USER") { lastAnswer = message.content; continue; }
    const text = withoutPhotoNote(message.content);
    if (CANCEL.test(text)) {
      indexes = [];
      lastAnswer = "";
      continue;
    }
    if (indexes.length && goesOn(message.content, lastAnswer)) { indexes.push(index); continues = index === last; }
    else if (asksForWork(text)) { indexes = [index]; continues = false; }
    // Another question in between leaves the assignment open, but is no part of it.
    else if (index === last) return null;
  }
  if (!indexes.length || indexes[indexes.length - 1] !== last) return null;
  return { texts: indexes.map((index) => withoutPhotoNote(messages[index]!.content)), indexes, continues, photo: indexes.some((index) => hadPhoto(messages[index]!.content)) };
}

/** The answers whose proposals the person has decided: an assignment never reaches past them. */
export const settledAnswers = (proposals: readonly { status: string; proposedByMessageId: string | null }[]): Set<string> =>
  new Set(proposals.flatMap((item) => item.proposedByMessageId && ["APPLIED", "APPROVED", "REJECTED", "UNDONE"].includes(item.status) ? [item.proposedByMessageId] : []));

/**
 * The tool calls an answer may make: three for a question, five for a work request, eight when several records are set up in one card –
 * each only when the company's admin allows more calls (moreToolCalls). Corrections of a refused proposal come besides (the runner).
 */
export function assignmentCalls(input: { workRequest: boolean; multiStep: boolean; moreToolCalls: boolean; base: number }): number {
  if (!input.moreToolCalls) return input.base;
  return input.multiStep ? ASSISTANT_CARD_MAX_TOOL_CALLS : input.workRequest ? ASSISTANT_WORK_MAX_TOOL_CALLS : input.base;
}

/** Whether the assignment sets up machines in Underhåll: then the server reads the places and machines before the model is asked. */
export const setsUpMaintenance = (assignment: Assignment | null) => Boolean(assignment && (/station|anläggning/i.test(assignment.texts.join("\n")) || namesMachinery(assignment.texts.join("\n"))) && !multiRecordSetup(assignment.texts.join("\n")));
