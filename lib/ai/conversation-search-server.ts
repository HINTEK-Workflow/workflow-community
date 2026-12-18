// Sök i egna äldre samtal – the reads (steg 5, 2026-12-13; the rules are in ./conversation-search.ts). Who is asking is never an
// argument: it is read from the session the call runs in (`context()`, inside runAsAi for the assistant), with the same checks as
// every route – signed in, an active member of the active company. Then two bounded reads with plain text search in Postgres: the
// person's own latest ACTIVE conversations in that company, and the newest messages in them that hold the words. No index of its
// own, no new table, nothing kept.
import "server-only";
import { prisma } from "@/lib/db";
import { context } from "@/lib/kfid/server";
import { getAiSharingPolicy } from "@/lib/ai/sharing-policy";
import { swedishDayKey } from "@/lib/swedish-time";
import {
  CONVERSATION_SEARCH_DAYS, CONVERSATION_SEARCH_MAX_CONVERSATIONS, CONVERSATION_SEARCH_MAX_ROWS, conversationExcerpt, conversationSearchAllowed,
  conversationSearchWords, rankConversationHits, type ConversationHit,
} from "@/lib/ai/conversation-search";

export type ConversationSearchResult = { words: string[]; hits: ConversationHit[] };

/**
 * The person's own earlier conversations that hold the words. `exceptConversationId`: the conversation the question is asked in
 * (it already goes with the question). Nothing when the company does not share earlier questions – checked again here, whatever
 * the caller offered the model.
 */
export async function searchMyConversations(input: { query: unknown; exceptConversationId?: string | null; now?: Date }): Promise<ConversationSearchResult> {
  const ctx = await context();
  const words = conversationSearchWords(input.query);
  if (!words.length) return { words, hits: [] };
  if (!conversationSearchAllowed(await getAiSharingPolicy(ctx.organizationId))) return { words, hits: [] };
  const now = input.now ?? new Date();
  const since = new Date(now.getTime() - CONVERSATION_SEARCH_DAYS * 86_400_000);
  // Only the person's own, only this company's, only those that are not archived (a removed conversation is archived).
  const conversations = await prisma.aiConversation.findMany({
    where: { organizationId: ctx.organizationId, createdById: ctx.user.id, status: "ACTIVE", lastMessageAt: { gte: since }, ...(input.exceptConversationId ? { id: { not: input.exceptConversationId } } : {}) },
    orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }], take: CONVERSATION_SEARCH_MAX_CONVERSATIONS, select: { id: true, title: true },
  });
  if (!conversations.length) return { words, hits: [] };
  const titles = new Map(conversations.map((conversation) => [conversation.id, conversation.title]));
  const holds = (word: string) => ({ content: { contains: word, mode: "insensitive" as const } });
  const read = (match: object) => prisma.aiMessage.findMany({
    where: { organizationId: ctx.organizationId, conversationId: { in: [...titles.keys()] }, createdAt: { gte: since }, ...match },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: CONVERSATION_SEARCH_MAX_ROWS, select: { conversationId: true, role: true, content: true, createdAt: true },
  });
  // Every word in the same message first; when nothing holds them all, any of them.
  let rows = await read({ AND: words.map(holds) });
  if (!rows.length && words.length > 1) rows = await read({ OR: words.map(holds) });
  const hits = rows.map((row): ConversationHit => {
    const lower = row.content.toLocaleLowerCase("sv");
    return {
      conversationId: row.conversationId, title: titles.get(row.conversationId) ?? "", date: swedishDayKey(row.createdAt), by: row.role === "USER" ? "person" : "assistant",
      excerpt: conversationExcerpt(row.content, words), matched: words.filter((word) => lower.includes(word)).length,
    };
  });
  return { words, hits: rankConversationHits(hits) };
}
