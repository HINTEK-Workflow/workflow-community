import { normalizeHashtags, safeLink, LINK_MAX } from "@/lib/meta/text";
import { normalizeRhythm, rhythmProblem, rhythmSlots, type Rhythm } from "./rhythm";

/**
 * Grupper av inlägg (2026-12-01), pure – shared by the page, the server and the tests.
 *
 * - A group lives in the same list as the posts on Inlägg. Ticking posts and pressing Schemalägg asks first for the group (a new
 *   one with a name, or an existing one); the ticked posts join it and are spread by the group's rhythm. That replaces Ny serie and
 *   Schemalägg i tur och ordning.
 * - The group's default sending settings (channels, hashtags, link and its tagging, AI marking) apply to its posts until a post
 *   changes them: when the group's value changes, a post that still has the group's old value follows; one that has its own keeps it.
 * - Dela upp takes ticked posts out of their group; ticking every post of a group dissolves the group. Slå ihop puts the ticked
 *   posts' groups and the ticked loose posts into one group, ordered by their planned time.
 * - Dragging a post to another place in the group keeps the group's planned times and gives them out again in the new order.
 */
export const GROUP_NAME_MAX = 80;
/** How many posts one group may hold. */
export const GROUP_POSTS_MAX = 60;

/** The settings a post follows until it is changed on its own. */
export const SHARED_FIELDS = ["toFacebook", "toInstagram", "toLinkedIn", "hashtags", "link", "campaignLinks", "aiGenerated"] as const;
export type SharedField = (typeof SHARED_FIELDS)[number];
export type GroupShared = { toFacebook: boolean; toInstagram: boolean; toLinkedIn: boolean; hashtags: string; link: string | null; campaignLinks: boolean; aiGenerated: boolean };
export type GroupSettings = GroupShared & { name: string } & Rhythm;
/** The look a new post in the group gets (null: the post's own default). */
export type GroupLook = { template: string | null; logoVariant: string | null; logoSize: string | null; logoPlate: string | null };

/** The group's channels in the schedule's words (facebook, instagram, linkedin). */
export const groupChannels = (group: Pick<GroupShared, "toFacebook" | "toInstagram" | "toLinkedIn">) =>
  [group.toFacebook ? "facebook" : null, group.toInstagram ? "instagram" : null, group.toLinkedIn ? "linkedin" : null].filter((value): value is string => Boolean(value));

/** Why the name cannot be used, or null. */
export function groupNameProblem(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Skriv ett namn på gruppen.";
  if (trimmed.length > GROUP_NAME_MAX) return `Namnet får vara högst ${GROUP_NAME_MAX} tecken.`;
  return null;
}

/** Why the group's settings cannot be saved, or null: a name, a rhythm, a channel and a safe link. */
export function groupSettingsProblem(settings: GroupSettings): string | null {
  return groupNameProblem(settings.name) ?? rhythmProblem(settings)
    ?? (!settings.toFacebook && !settings.toInstagram && !settings.toLinkedIn ? "Välj Facebook, Instagram, LinkedIn eller flera." : null)
    ?? (settings.link && (!safeLink(settings.link) || settings.link.length > LINK_MAX) ? "Länken ska börja med https://." : null);
}

/** The settings as they are stored: the name trimmed, the rhythm in order, the hashtags normalised and an empty link null. */
export function cleanGroupSettings(settings: GroupSettings): GroupSettings {
  return { ...settings, ...normalizeRhythm(settings), name: settings.name.trim().slice(0, GROUP_NAME_MAX), hashtags: normalizeHashtags(settings.hashtags), link: settings.link?.trim() || null };
}

/**
 * The changes a post gets when the group's shared settings go from `before` to `after`: only the fields that changed in the group
 * AND that the post still has as the group had them (a post that has its own value keeps it).
 */
export function inheritedChanges(post: GroupShared, before: GroupShared, after: GroupShared): Partial<GroupShared> {
  const changes: Partial<GroupShared> = {};
  for (const field of SHARED_FIELDS) {
    if (before[field] === after[field]) continue;
    if ((post[field] ?? null) !== (before[field] ?? null)) continue;
    (changes as Record<SharedField, unknown>)[field] = after[field];
  }
  return changes;
}

/** What a new post in the group starts with: the group's shared settings and its look. */
export function groupPostDefaults(group: GroupShared & GroupLook) {
  return {
    toFacebook: group.toFacebook, toInstagram: group.toInstagram, toLinkedIn: group.toLinkedIn, hashtags: group.hashtags, link: group.link, campaignLinks: group.campaignLinks, aiGenerated: group.aiGenerated,
    ...(group.template ? { template: group.template } : {}), ...(group.logoVariant ? { logoVariant: group.logoVariant } : {}), ...(group.logoSize ? { logoSize: group.logoSize } : {}),
    ...(group.logoPlate ? { logoPlate: group.logoPlate } : {}),
  };
}

/** A post of a group as the order sees it: its planned time (an active schedule), or null. */
export type OrderedPost = { id: string; position: number; at: Date | null };

/** The group's order: by position, then by planned time, then by id (a stable order). */
export function inOrder<T extends OrderedPost>(posts: readonly T[]): T[] {
  return [...posts].sort((left, right) => left.position - right.position || (left.at?.getTime() ?? Infinity) - (right.at?.getTime() ?? Infinity) || left.id.localeCompare(right.id));
}

/**
 * After a drop: the posts in the new order, and for those that have a planned time, the group's own times (sorted) given out again
 * in the new order – so the first planned post goes first, and no time outside the group's is ever used (one post per slot).
 * Only posts whose time changes are returned in `moved`.
 */
export function reorderTimes(order: readonly string[], posts: readonly OrderedPost[]): { positions: { id: string; position: number }[]; moved: { id: string; at: Date }[] } | { error: string } {
  const known = new Map(posts.map((post) => [post.id, post]));
  if (new Set(order).size !== order.length) return { error: "Ett inlägg finns två gånger i listan." };
  if (order.length !== posts.length || order.some((id) => !known.has(id))) return { error: "Gruppen har ändrats. Ladda om sidan." };
  const times = posts.flatMap((post) => (post.at ? [post.at] : [])).sort((left, right) => left.getTime() - right.getTime());
  const planned = order.filter((id) => known.get(id)!.at);
  const moved: { id: string; at: Date }[] = [];
  planned.forEach((id, index) => { if (known.get(id)!.at!.getTime() !== times[index].getTime()) moved.push({ id, at: times[index] }); });
  return { positions: order.map((id, position) => ({ id, position })), moved };
}

/**
 * Slå ihop: the posts of the chosen groups and the chosen loose posts, in one order – by planned time, those without one after
 * (in their group's order, the loose ones last). The target is the group with the most posts (the first on a tie).
 */
export function mergePlan(groups: readonly { id: string; createdAt: Date; posts: readonly OrderedPost[] }[], loose: readonly OrderedPost[]): { target: string; order: string[] } | { error: string } {
  if (!groups.length) return { error: "Markera inlägg i minst en grupp." };
  if (groups.length < 2 && !loose.length) return { error: "Markera inlägg i två grupper, eller i en grupp och inlägg utanför." };
  const target = [...groups].sort((left, right) => right.posts.length - left.posts.length || left.createdAt.getTime() - right.createdAt.getTime())[0].id;
  const all = [...groups.flatMap((group, rank) => inOrder(group.posts).map((post, index) => ({ post, rank, index }))), ...loose.map((post, index) => ({ post, rank: groups.length, index }))];
  if (all.length > GROUP_POSTS_MAX) return { error: `En grupp kan ha högst ${GROUP_POSTS_MAX} inlägg.` };
  all.sort((left, right) => (left.post.at?.getTime() ?? Infinity) - (right.post.at?.getTime() ?? Infinity) || left.rank - right.rank || left.index - right.index);
  return { target, order: all.map((entry) => entry.post.id) };
}

/**
 * Dela upp: the chosen posts leave their groups. A group whose every post is chosen is dissolved (the posts stay as loose posts).
 * Returns the groups to dissolve and the posts that leave a group that stays.
 */
export function splitPlan(groups: readonly { id: string; postIds: readonly string[] }[], chosen: readonly string[]): { dissolve: string[]; out: string[] } {
  const picked = new Set(chosen);
  const dissolve: string[] = [];
  const out: string[] = [];
  for (const group of groups) {
    const mine = group.postIds.filter((id) => picked.has(id));
    if (!mine.length) continue;
    if (mine.length === group.postIds.length) dissolve.push(group.id);
    else out.push(...mine);
  }
  return { dissolve, out };
}

/** New posts join after the group's last one, in the given order; posts already in the group keep their place. */
export function appendPositions(existing: readonly { id: string; position: number }[], added: readonly string[]): { id: string; position: number }[] {
  const inGroup = new Set(existing.map((post) => post.id));
  let next = existing.reduce((max, post) => Math.max(max, post.position + 1), 0);
  return added.filter((id) => !inGroup.has(id)).map((id) => ({ id, position: next++ }));
}

/**
 * After a new rhythm: the group's planned posts, in the group's order, on the rhythm's next free times (never in another post's
 * slot – `taken` holds the other posts' times, not the group's own).
 */
export function respreadByRhythm(planned: readonly string[], rhythm: Rhythm, options: { taken?: readonly Date[]; now?: Date } = {}): { id: string; at: Date }[] | { error: string } {
  if (!planned.length) return [];
  const slots = rhythmSlots(rhythm, { count: planned.length, ...options });
  if (slots.length < planned.length) return { error: "Det finns inte tillräckligt många tider inom ett år. Välj fler veckodagar." };
  return planned.map((id, index) => ({ id, at: slots[index] }));
}

/** How a group stands, as its card and row show it. */
export type GroupState = "waiting" | "scheduled" | "published" | "draft" | "failed";
export const GROUP_STATE_LABEL: Record<GroupState, { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" }> = {
  waiting: { label: "Väntar på godkännande", tone: "warning" },
  scheduled: { label: "Schemalagd", tone: "info" },
  published: { label: "Publicerad", tone: "success" },
  failed: { label: "Misslyckades", tone: "danger" },
  draft: { label: "Utkast", tone: "neutral" },
};

/** The group's state from its posts and their schedules: waiting for approval first, then planned, failed, all published, else drafts. */
export function groupState(posts: readonly { status: string }[], items: readonly { status: string }[]): GroupState {
  if (items.some((item) => item.status === "needs_approval")) return "waiting";
  if (items.some((item) => item.status === "scheduled" || item.status === "running")) return "scheduled";
  if (items.some((item) => item.status === "failed") && posts.some((post) => post.status !== "published")) return "failed";
  if (posts.length && posts.every((post) => post.status === "published")) return "published";
  return "draft";
}
