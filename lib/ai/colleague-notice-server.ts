// Notis till en kollega (agenten steg 5, 2026-12-13; docs/agent-plan.md avsnitt G). The assistant may propose a short
// notice to ONE colleague. The recipient is never an address and never anyone outside the company: the server itself looks the
// person up among the company's active members – when the proposal is laid, and again when the sender clicks Godkänn, so a
// colleague who has left in between gets nothing. The notice is a row in the bell (lib/workflow/team-notice.ts, COLLEAGUE_NOTE),
// with the sender's name; nothing is sent by e-mail, push or SMS, and nothing leaves Workflow.
import "server-only";
import { prisma } from "@/lib/db";
import { ApiError, type Context } from "@/lib/kfid/server";
import { COLLEAGUE_NOTE_TYPE, colleagueNoteKeyStart, colleagueNoteText, recordTeamNotice, TEAM_NOTICE_CHANNEL } from "@/lib/workflow/team-notice";

type Sender = Pick<Context, "organizationId" | "user">;
export type Colleague = { userId: string; name: string };

/** At most this many members are read to find one by name (bounded read; a larger company names the colleague in full). */
const MEMBER_LIMIT = 1_000;
const activeMember = (organizationId: string) => ({ organizationId, isActive: true, user: { isActive: true }, organization: { isActive: true } });
const words = (text: string) => text.toLocaleLowerCase("sv").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const displayName = (user: { name: string | null }) => (user.name ?? "").replace(/\s+/g, " ").trim();

/** The colleague as an active member of the sender's own company right now, or null. Never the sender. */
export async function activeColleague(sender: Sender, userId: string): Promise<Colleague | null> {
  if (!userId || userId === sender.user.id) return null;
  const member = await prisma.organizationMember.findFirst({ where: { ...activeMember(sender.organizationId), userId }, select: { userId: true, user: { select: { name: true } } } });
  return member ? { userId: member.userId, name: displayName(member.user) || "Kollega" } : null;
}

export const NOT_AN_ADDRESS = "Ange kollegans namn. En notis går bara till en kollega i samma företag, aldrig till en e-postadress, ett telefonnummer eller någon utanför företaget.";
export const NO_COLLEAGUE = "Det finns ingen aktiv kollega med det namnet i företaget. Fråga personen vem som menas; hitta aldrig på en mottagare.";
export const SEVERAL_COLLEAGUES = "Flera kollegor i företaget passar på det namnet. Be personen skriva hela namnet.";
export const NOT_YOURSELF = "En notis går till en kollega, inte till personen själv.";

/**
 * The one colleague the model meant: a user id a tool answered with, or a name – whole, or the words it begins with ("Anna" for
 * "Anna Berg") when only one colleague fits. Anything else is refused in words the model can pass on; nobody's name is given back.
 */
export async function findColleague(sender: Sender, recipient: string): Promise<{ ok: true; colleague: Colleague } | { ok: false; error: string }> {
  const asked = recipient.replace(/\s+/g, " ").trim().slice(0, 120);
  if (!asked) return { ok: false, error: NOT_AN_ADDRESS };
  const members = await prisma.organizationMember.findMany({ where: activeMember(sender.organizationId), orderBy: { createdAt: "asc" }, take: MEMBER_LIMIT, select: { userId: true, user: { select: { name: true } } } });
  const people = members.map((member) => ({ userId: member.userId, name: displayName(member.user) }));
  // An e-mail address, a link or a phone number is never looked up as a name (an id a tool answered with is matched as it is, below).
  if (!people.some((person) => person.userId === asked) && (/@|https?:|www\./i.test(asked) || /^[+\d][\d\s()-]{4,}$/.test(asked))) return { ok: false, error: NOT_AN_ADDRESS };
  const one = (found: typeof people): { ok: true; colleague: Colleague } | { ok: false; error: string } | null => {
    if (!found.length) return null;
    if (found.length > 1) return { ok: false, error: SEVERAL_COLLEAGUES };
    if (found[0]!.userId === sender.user.id) return { ok: false, error: NOT_YOURSELF };
    return { ok: true, colleague: { userId: found[0]!.userId, name: found[0]!.name || "Kollega" } };
  };
  const want = words(asked);
  return one(people.filter((person) => person.userId === asked))
    ?? one(people.filter((person) => person.name && person.name.toLocaleLowerCase("sv") === asked.toLocaleLowerCase("sv")))
    // Every word asked for begins a word of the name; a single match only.
    ?? (want.length ? one(people.filter((person) => { const own = words(person.name); return want.every((word) => own.some((part) => part.startsWith(word))); })) : null)
    ?? { ok: false, error: NO_COLLEAGUE };
}

/**
 * Godkänn: the notice is written for the colleague – checked again now, in the sender's own company. `sender` is the person whose
 * session approved; the key carries the proposal and the sender, never the text.
 */
export async function sendColleagueNote(sender: Sender, input: { proposalId: string; recipientId: string; text: string }): Promise<Colleague> {
  if (!colleagueNoteText(input.text)) throw new ApiError(400, "Notisen har ingen text.");
  const colleague = await activeColleague(sender, input.recipientId);
  if (!colleague) throw new ApiError(409, "Mottagaren är inte längre en aktiv kollega i företaget. Notisen skickades inte.");
  const told = await recordTeamNotice(prisma, { organizationId: sender.organizationId, type: COLLEAGUE_NOTE_TYPE, ref: input.proposalId, actorId: sender.user.id, userIds: [colleague.userId] });
  if (!told.length) throw new ApiError(409, "Notisen skickades inte.");
  return colleague;
}

/** Ångra: the notice is taken out of the colleague's bell (what the colleague has already read cannot be unread). */
export async function takeBackColleagueNote(sender: Sender, proposalId: string) {
  await prisma.noticeDelivery.deleteMany({ where: { organizationId: sender.organizationId, channel: TEAM_NOTICE_CHANNEL, key: { startsWith: colleagueNoteKeyStart(proposalId) } } });
}
