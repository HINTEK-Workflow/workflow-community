import { AI_NAME } from "@/lib/ai/assistant-name";

/**
 * The assistant for visitors who are not signed in (2026-12-13): one engine and one route (lib/api-handlers/visitor-chat.ts) with
 * three entries. The browser says only which entry and the question (the demo also who asks); instructions, facts and links are the
 * server's. This file is what both sides share, so it has no check library and nothing of the app: it is part of the public pages.
 */
export const VISITOR_ENTRIES = ["demo", "kontakt", "fragor"] as const;
export type VisitorEntry = (typeof VISITOR_ENTRIES)[number];
/** The entries on the public site; the demo has its own chat window. */
export type SiteVisitorEntry = Exclude<VisitorEntry, "demo">;

/**
 * How much visitors may ask until the owner has chosen (Kontakter › Inställningar, 2026-12-14): questions a day per visitor, counted
 * together for every entry, questions a day for everyone, and the entries that are open. The server counts (RATE_RULES.visitorChatIp, visitorChatDay).
 */
export type VisitorChatSettings = { entries: Record<VisitorEntry, boolean>; perVisitor: number; perDay: number };
export const VISITOR_CHAT_DEFAULTS: VisitorChatSettings = { entries: { demo: true, kontakt: true, fragor: true }, perVisitor: 10, perDay: 200 };
/** What an extension adds: the owner's choices, and which of the owner's keywords a question has (nothing of it is kept). */
export type VisitorDesk = { settings: VisitorChatSettings; topics(question: string): { ids: string[]; signal: boolean } };
/** The longest question per entry; on the contact page the visitor describes what they need. */
export const VISITOR_QUESTION_MAX: Record<VisitorEntry, number> = { demo: 300, kontakt: 600, fragor: 300 };
export const VISITOR_CHAT_PATH = "/api/visitor-chat";

/** A link the server chose from its own list; the model only names a code. */
export type VisitorLink = { title: string; href: string };
/** answer: built on the facts; missing: the facts do not have it; off-topic: about something else. Only an answer has the model's text. */
export type VisitorOutcome = "answer" | "missing" | "off-topic";
export type VisitorReply<Link = VisitorLink> = { outcome: VisitorOutcome; answer: string; citations: Link[]; left: number; /** kontakt: a message to read, change and send oneself. */ draft?: string; /** The question asks for a price, a visit or the like: the page offers to get in touch. */ signal?: true };
export type VisitorChatState = { open: boolean; left: number };

/** What an entry gives the engine: the facts with a code per line, and the only links an answer may have. */
export type VisitorSource<Link = VisitorLink> = { instructions: string; text: string; links: ReadonlyMap<string, Link>; /** Every answer must name a fact it is built on. */ grounded: boolean; draft: boolean };

export const visitorLeftLine = (left: number) => left <= 0 ? "Det var dagens sista fråga." : left === 1 ? "Du har 1 fråga kvar i dag." : `Du har ${left} frågor kvar i dag.`;

/**
 * The model's text as a visitor may see it: without the facts' codes, and without addresses. An address the model has written is never
 * shown, since the links are the server's.
 */
export function visitorText(value: string): string {
  return value
    .replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
    .replace(/\s*\[[A-Z]{1,2}\d+(?:,\s*[A-Z]{1,2}\d+)*\]/g, "")
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, "")
    .replace(/[<>]/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([.,!?])/g, "$1")
    .trim();
}

// Short (2026-12-17: "inte så utdragen text"), in one line with the newsletter's under Kontakta oss.
export const VISITOR_AI_NOTE = `${AI_NAME} är en AI och kan svara fel. Skriv inga personuppgifter i chatten.`;
export const VISITOR_USED_UP = "Dagens frågor är slut.";
export const VISITOR_DOWN = `${AI_NAME} svarar inte just nu.`;
export const VISITOR_MISSING = "Det hittar jag inte svaret på i våra texter.";
export const VISITOR_OFF_TOPIC = "Jag kan bara svara på frågor om Workflow.";
