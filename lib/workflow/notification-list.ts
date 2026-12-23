import { swedishDayKey } from "@/lib/swedish-time";
import { LIST_SORT_LABEL } from "@/lib/list-filter";
import { FAULT_NOTICE_PREFIX } from "@/lib/operator/admin-notice";
import { ABSENCE_CONFLICT_PREFIX, noticeKey } from "./notice-channels";
import { NOTIFICATION_PAGE, type TaskNotification } from "./task-notifications";
import { UNTAKEN_PREFIX } from "./group-notices";
import { ROUND_FOLLOW_UP_URGENT_PREFIX } from "./round-follow-up";
import { COLLEAGUE_NOTE_ID_PREFIX } from "./team-notice";

/**
 * Notislistan (beslut 4, 2026-11-01): one list with the tabs Till mig and Teamet, Oläst and Läst, and "Läs alla". "Kräver åtgärd"
 * stands on top whichever tab is open and also goes as e-mail and push from the start. A repeated reminder is one row per day.
 *
 * Read state: a mark per person and notice in NoticeDelivery (channel READ, key `noticeKey`), so a reminder that becomes more
 * pressing is unread again and the same person never reads for someone else. Pure: what requires action, the rows and
 * the answer; the marks are written in lib/workflow/notification-list-server.ts, and Local has no marks (one user, no tabs).
 */
export const NOTICE_READ_CHANNEL = "READ";
export const NOTIFICATION_TABS = ["mine", "team"] as const;
export type NotificationTab = (typeof NOTIFICATION_TABS)[number];
export const NOTIFICATION_STATES = ["unread", "read", "all"] as const;
export type NotificationState = (typeof NOTIFICATION_STATES)[number];
export const NOTIFICATION_TAB_LABEL: Record<NotificationTab, string> = { mine: "Till mig", team: "Teamet" };
export const NOTIFICATION_STATE_LABEL: Record<NotificationState, string> = { unread: "Oläst", read: "Läst", all: "Alla" };
/** Notiser som listsida (2026-12-21): the sorts beside the search. Viktigast först is the bell's own order. */
export const NOTIFICATION_SORTS = ["important", "recent", "due", "title"] as const;
export type NotificationSort = (typeof NOTIFICATION_SORTS)[number];
export const NOTIFICATION_SORT_LABEL: Record<NotificationSort, string> = { important: "Viktigast först", recent: "Senaste först", due: LIST_SORT_LABEL.due, title: LIST_SORT_LABEL.title };
/** What a notice is called when it has no label of its own; shown on its row and found by the search. */
export const NOTICE_KIND_LABEL: Record<TaskNotification["kind"], string> = { WORK_ORDER: "Arbetsorder", RISK_ASSESSMENT: "Riskbedömning", FORM: "Formulär", ROUND: "Rond", FOLLOW_UP: "Arbetsorder färdigställd", SELF_INSPECTION: "Egenkontroll", NEWSLETTER_DRAFT: "Utskick", ASSIGNED: "Tilldelad dig", OBSTACLE: "Hinder rapporterat", QUOTE: "Offert besvarad", CLOSURE: "Avslutat avtal", MACHINE_ALARM: "Maskinlarm", MACHINE_NOTE: "Maskinlarm", SERVER_UPDATES: "Server", OPERATOR: "Operatörskonto", TEAM: "Teamet", COMMENT: "Kommentar", ISSUE_REPORT: "Felrapport", NEWS: "Nyhet", BETA_END: "Betan slutar", ISSUE_UPDATE: "Ärenden", TRIAL_END: "Provperiod" };
export const noticeLabel = (item: Pick<TaskNotification, "kind" | "label">) => item.label ?? NOTICE_KIND_LABEL[item.kind];
export const REQUIRED_LABEL = "Kräver åtgärd";
/** How many rows "Kräver åtgärd" shows on top. */
export const REQUIRED_MAX = 20;
export { ABSENCE_CONFLICT_PREFIX };

/**
 * What "Kräver åtgärd" holds (fråga 4): a reported obstacle, what must be reported to the authority, a deviation of the grade
 * Hög or Akut until it is done (lib/self-inspection/model.ts decides who gets the row), a fault report, an absence that hits
 * planned work; and an Akut work order and a machine alarm, which already come first. "Behöver åtgärdas" as a task status is the
 * status of that one task and stays a reminder like the others.
 */
export function requiresAction(item: Pick<TaskNotification, "id" | "kind" | "urgent">) {
  return Boolean(item.urgent) || item.kind === "OBSTACLE" || item.kind === "MACHINE_ALARM"
    || item.id.startsWith(FAULT_NOTICE_PREFIX) || item.id.startsWith(ABSENCE_CONFLICT_PREFIX)
    || item.id.startsWith("self-inspection:reportable:") || item.id.startsWith("self-inspection:severe:")
    // Akut från ronden (2026-11-27, lib/workflow/round-follow-up.ts): arbetsledare and admin are told in the app and by e-mail.
    || item.id.startsWith(ROUND_FOLLOW_UP_URGENT_PREFIX);
}

/**
 * Goes by e-mail and push from the start: the five of fråga 4. An Akut work order stands on top but has its own kind to choose; a
 * machine alarm has its own path with the company's hours and the person's yes to the night (lib/machine/alarm-delivery.ts).
 * A deviation the person reported themselves stands in their list but is not mailed back to them.
 */
export const sendsFromTheStart = (item: Pick<TaskNotification, "id" | "kind" | "urgent" | "selfReported">) => item.kind !== "MACHINE_ALARM" && !item.urgent && !item.selfReported && requiresAction(item);

export type NotificationRow = { row: TaskNotification; members: TaskNotification[] };

/** Which rows are one and the same reminder today: late rounds per day, and a person's events about the same thing per day. */
function repeatKey(item: TaskNotification) {
  if (requiresAction(item)) return null;
  // A colleague's message (lib/workflow/team-notice.ts) is its own row: two messages the same day are two texts to read.
  if (item.id.startsWith(COLLEAGUE_NOTE_ID_PREFIX)) return null;
  const audience = item.audience ?? "mine";
  if (item.kind === "ROUND" && item.deadline === "OVERDUE" && item.id.startsWith("ROUND:") && item.dueDate) return `ROUND|${audience}|${item.dueDate}`;
  if ((item.kind === "TEAM" || item.kind === "COMMENT" || item.id.startsWith("ROUND_NOT_DONE:")) && item.assignedAt) return `${item.kind}|${audience}|${item.href}|${swedishDayKey(new Date(item.assignedAt))}`;
  return null;
}

/** "Upprepade påminnelser samlas till en rad per dag": the first of them stands for the rest, with how many they are. */
export function collapseRepeated(items: readonly TaskNotification[]): NotificationRow[] {
  const groups = new Map<string, TaskNotification[]>();
  const rows: { key: string | null; item: TaskNotification }[] = [];
  for (const item of items) {
    const key = repeatKey(item);
    if (key && groups.has(key)) { groups.get(key)!.push(item); continue; }
    if (key) groups.set(key, [item]);
    rows.push({ key, item });
  }
  return rows.map(({ key, item }) => {
    const members = key ? groups.get(key)! : [item];
    if (members.length === 1) return { row: item, members };
    const read = members.every((member) => member.read);
    const { read: _read, ...first } = item;
    void _read;
    const row: TaskNotification = { ...first, id: `REPEAT:${key}`, repeats: members.length, ...(read ? { read: true } : {}) };
    if (item.kind === "ROUND") return { row: { ...row, title: `${members.length} ronder inte klara`, detail: members.slice(0, 3).map((member) => member.title).join(", ") + (members.length > 3 ? " med flera" : ""), href: "/?view=rounds" }, members };
    if (item.kind === "COMMENT") return { row: { ...row, label: "Nya kommentarer", detail: `${members.length} nya kommentarer. ${item.detail ?? ""}`.trim() }, members };
    return { row: { ...row, detail: `${members.length} händelser. ${item.detail ?? ""}`.trim() }, members };
  });
}

export type NotificationCounts = { mineUnread: number; mineRead: number; teamUnread: number; teamRead: number; required: number; teamRequired: number; bell: number };

const audienceOf = (item: Pick<TaskNotification, "audience">): NotificationTab => item.audience ?? "mine";

/**
 * The bell counts what is new for the person, and what requires action in the team – not every reminder the team has. Till mig holds
 * exactly that (2026-11-05: the bell said 14 while the tabs said 10 and 3, as what requires action stood outside the tabs).
 */
export function notificationCounts(rows: readonly NotificationRow[], canTeam: boolean): NotificationCounts {
  const counts: NotificationCounts = { mineUnread: 0, mineRead: 0, teamUnread: 0, teamRead: 0, required: 0, teamRequired: 0, bell: 0 };
  for (const { row } of rows) {
    const audience = audienceOf(row);
    if (audience === "team" && !canTeam) continue;
    const required = !row.read && requiresAction(row);
    if (required) { counts.required++; if (audience === "team") counts.teamRequired++; }
    // A row in "Kräver åtgärd" is counted there, not again in its tab.
    if (row.read) { if (audience === "mine") counts.mineRead++; else counts.teamRead++; }
    else if (!required) { if (audience === "mine") counts.mineUnread++; else counts.teamUnread++; }
  }
  counts.bell = counts.required + counts.mineUnread;
  return counts;
}

/** What a tab's pill says: Till mig is the bell, Teamet everything unread of the team. */
export const notificationTabCount = (counts: NotificationCounts | undefined, tab: NotificationTab) => !counts ? 0 : tab === "mine" ? counts.bell : counts.teamUnread + counts.teamRequired;

/** The sections of the page (2026-11-05), in order. Every row is in exactly one. */
export const NOTIFICATION_SECTIONS = [
  { key: "required", label: REQUIRED_LABEL },
  { key: "machines", label: "Maskiner och larm" },
  { key: "work", label: "Arbetsordrar och uppgifter" },
  { key: "reminders", label: "Påminnelser" },
] as const;
export type NotificationSection = (typeof NOTIFICATION_SECTIONS)[number]["key"];
const WORK_KINDS = new Set<TaskNotification["kind"]>(["WORK_ORDER", "RISK_ASSESSMENT", "FORM", "ROUND", "ASSIGNED", "OBSTACLE", "FOLLOW_UP", "QUOTE", "TEAM", "COMMENT"]);
/** What stands in the list only until it is solved: read, it is still not done, so it keeps its place under Kräver åtgärd. */
const staysRequired = (item: Pick<TaskNotification, "id" | "kind" | "urgent">) => (Boolean(item.urgent) && item.kind !== "MACHINE_ALARM")
  || item.id.startsWith("self-inspection:reportable:") || item.id.startsWith("self-inspection:severe:");
/**
 * What comes from a machine has its own section, except an unread alarm with an open work order: it stands in Kräver åtgärd
 * (2026-11-06). One list as an inbox (2026-12-21): what is left until it is solved stays under Kräver åtgärd also when
 * it is read, only toned down. An alarm and an obstacle are also read once they are solved, so those leave it.
 */
export function notificationSection(item: Pick<TaskNotification, "id" | "kind" | "urgent" | "read">): NotificationSection {
  if (item.kind === "MACHINE_ALARM" && !item.read) return "required";
  if (item.kind === "MACHINE_ALARM" || item.kind === "MACHINE_NOTE" || item.kind === "OPERATOR" || item.id.startsWith(FAULT_NOTICE_PREFIX)) return "machines";
  if (requiresAction(item) && (!item.read || staysRequired(item))) return "required";
  return WORK_KINDS.has(item.kind) ? "work" : "reminders";
}
/** `held`: the section a row stood in when it was read on this visit, so it does not move to another one under the pointer. */
export function notificationsBySection<T extends Pick<TaskNotification, "id" | "kind" | "urgent" | "read">>(items: readonly T[], held: Readonly<Record<string, NotificationSection>> = {}) {
  return NOTIFICATION_SECTIONS.map((section) => ({ ...section, items: items.filter((item) => (held[item.id] ?? notificationSection(item)) === section.key) })).filter((section) => section.items.length);
}

/** The search: every word is in what the row shows – its name, what it is, the line under it, who it is from and its date. */
export function noticeMatches(item: TaskNotification, search: string): boolean {
  const words = search.toLocaleLowerCase("sv-SE").split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [item.title, noticeLabel(item), item.detail, item.assignedBy, item.dueDate].filter(Boolean).join(" ").toLocaleLowerCase("sv-SE");
  return words.every((word) => text.includes(word));
}
/** The rows in the chosen order; those without the date sorted by come last, and equal rows keep the bell's order. */
export function sortNotices<T extends Pick<TaskNotification, "title" | "dueDate" | "assignedAt">>(items: readonly T[], sort: NotificationSort): T[] {
  if (sort === "important") return [...items];
  const byDate = (a: string | undefined, b: string | undefined, step: 1 | -1) => a === b ? 0 : !a ? 1 : !b ? -1 : a < b ? -step : step;
  // When it came; a reminder without a time of its own stands at its date (a deadline that has passed is the older news).
  const at = (item: T) => item.assignedAt || item.dueDate || undefined;
  return items.map((item, index) => ({ item, index })).sort((a, b) => (sort === "title" ? a.item.title.localeCompare(b.item.title, "sv-SE", { numeric: true })
    : sort === "due" ? byDate(a.item.dueDate || undefined, b.item.dueDate || undefined, 1) : byDate(at(a.item), at(b.item), -1)) || a.index - b.index).map(({ item }) => item);
}

export type NotificationQuery = { tab: NotificationTab; state: NotificationState; limit: number; canTeam: boolean; /** Sök in the tab. */ search?: string; sort?: NotificationSort };

/** A page of Oläst and Läst together: the unread ones are always on it, in their ordinary places, and the read ones fill it up. */
function unreadOnPage<T extends { read?: boolean }>(items: readonly T[], limit: number): T[] {
  if (items.length <= limit) return [...items];
  const page = new Set([...items.filter((item) => !item.read), ...items.filter((item) => item.read)].slice(0, limit));
  return items.filter((item) => page.has(item));
}

/**
 * The answer to the list: what requires action comes with Till mig, and with Teamet when it is the team's, then the tab's rows. Bounded
 * by `limit`. The search narrows the rows and the figures on Oläst, Läst and Alla (`states`), never the bell's own (`counts`).
 */
export function notificationListAnswer(rows: readonly NotificationRow[], query: NotificationQuery) {
  const counts = notificationCounts(rows, query.canTeam);
  const sort = query.sort ?? "important";
  const visible = rows.map(({ row }) => row).filter((row) => (audienceOf(row) === "mine" || query.canTeam) && noticeMatches(row, query.search ?? ""));
  const unreadRequired = (row: TaskNotification) => !row.read && requiresAction(row);
  const required = visible.filter((row) => unreadRequired(row) && (query.tab === "mine" || audienceOf(row) === "team"));
  const tabRows = query.tab === "team" && !query.canTeam ? [] : visible.filter((row) => audienceOf(row) === query.tab && !unreadRequired(row));
  const read = tabRows.filter((row) => row.read);
  const items = query.state === "all" ? tabRows : query.state === "read" ? read : tabRows.filter((row) => !row.read);
  return {
    // Visa fler reads a larger page, and then also more of what requires action.
    required: sortNotices(required, sort).slice(0, query.limit > NOTIFICATION_PAGE ? query.limit : REQUIRED_MAX), requiredTotal: required.length,
    items: unreadOnPage(sortNotices(items, sort), query.limit), total: items.length,
    states: { unread: tabRows.length - read.length + required.length, read: read.length, all: tabRows.length + required.length } satisfies Record<NotificationState, number>,
    counts, canTeam: query.canTeam,
  };
}
export type NotificationListAnswer = ReturnType<typeof notificationListAnswer> & { today: string };

export const parseNotificationTab = (value: string | null): NotificationTab | null => NOTIFICATION_TABS.includes(value as NotificationTab) ? value as NotificationTab : null;
export const parseNotificationState = (value: string | null): NotificationState => NOTIFICATION_STATES.includes(value as NotificationState) ? value as NotificationState : "unread";
export const parseNotificationSort = (value: string | null): NotificationSort => NOTIFICATION_SORTS.includes(value as NotificationSort) ? value as NotificationSort : "important";
/** What the list's address asks for besides the tab, the same for the server and the demo. */
export const notificationListQuery = (params: URLSearchParams) => ({ state: parseNotificationState(params.get("state")), sort: parseNotificationSort(params.get("sort")), search: (params.get("q") ?? "").trim().slice(0, 100) });

/**
 * The marks of what a person read: one row, or every unread row in a tab. "Läs alla" leaves "Kräver åtgärd" – read is not done
 * – and those rows are marked one at a time, by choice. The marks are the raw notices behind each row.
 */
export function keysToMarkRead(rows: readonly NotificationRow[], target: { id: string } | { tab: NotificationTab; canTeam: boolean }): string[] {
  const chosen = "id" in target
    ? rows.filter(({ row }) => row.id === target.id)
    : target.tab === "team" && !target.canTeam ? []
    : rows.filter(({ row }) => !row.read && !requiresAction(row) && audienceOf(row) === target.tab);
  return [...new Set(chosen.flatMap(({ members }) => members.filter((member) => !member.read).map((member) => noticeKey(member))))];
}

/**
 * Ta bort notiser (#66, 2026-12-10; som i e-posten 2026-12-22): a person removes notices from their own list. The mark is the
 * person's own (channel HIDDEN, key `noticeKey`), like a read mark, and a removed notice is marked read too, so it is never counted or
 * sent again. A notice is computed from the thing itself (a late work order, a comment), so it stays away only while it is the same:
 * when something new happens with it (it gets late or more pressing, one more comment) it has a new key and comes back as unread.
 * Nothing else changes: the work order, the alarm or the comment is still there. What requires action is removed only once it is read.
 */
export const NOTICE_HIDDEN_CHANNEL = "HIDDEN";
/**
 * Markera som oläst (2026-12-22, som i e-posten): the person's own mark that a notice is unread again, also one whose read state
 * comes from the thing itself (Tilldelad dig opened, a comment seen). It goes when the person reads or removes the notice again.
 */
export const NOTICE_UNREAD_CHANNEL = "UNREAD";
/** At most this many rows marked at once (Markera alla on a page of the list). */
export const NOTIFICATION_MARK_MAX = 200;
/** What the buttons over the marked rows do: Markera som läst, Markera som oläst and Ta bort. */
export const NOTICE_MARKS = ["read", "unread", "hide"] as const;
export type NoticeMark = (typeof NOTICE_MARKS)[number];
export const HIDE_REFUSED = "Det som kräver åtgärd går att ta bort först när det är läst.";
export const NOTICE_GONE = "Notisen finns inte längre. Det den handlade om kan redan vara klart.";
/** Ta bort takes a read row, and an unread one that does not require action (read is not done). */
export const canHide = (row: Pick<TaskNotification, "id" | "kind" | "urgent" | "read">) => Boolean(row.read) || !requiresAction(row);

/**
 * The marked rows the server acts on, from what it computed for the person itself: `done` the rows that end up as asked (already so
 * counts), `missing` those no longer in the list, `refused` what may not be removed yet, and `keys` the stored marks behind them.
 */
export function marksFor(rows: readonly NotificationRow[], ids: readonly string[], mark: NoticeMark) {
  const wanted = new Set(ids);
  const found = rows.filter(({ row }) => wanted.has(row.id));
  const allowed = found.filter(({ row }) => mark !== "hide" || canHide(row));
  const chosen = allowed.filter(({ row }) => mark === "hide" || (mark === "read" ? !row.read : Boolean(row.read)));
  const here = new Set(found.map(({ row }) => row.id));
  return {
    done: allowed.map(({ row }) => row.id),
    missing: [...wanted].filter((id) => !here.has(id)),
    refused: found.filter((entry) => !allowed.includes(entry)).map(({ row }) => row.id),
    keys: [...new Set(chosen.flatMap(({ members }) => members.map((member) => noticeKey(member))))],
  };
}
/** The marks for marked rows: read (Markera som läst), unread again (Markera som oläst) or removed (Ta bort). */
export const keysForMarked = (rows: readonly NotificationRow[], ids: readonly string[], mark: NoticeMark): string[] => marksFor(rows, ids, mark).keys;

/** Leaves out the read notices the person has removed. An unread one always stays (Ta bort marks it read as well). */
export function withoutHidden<T extends Pick<TaskNotification, "id" | "urgent" | "deadline" | "needsAction" | "dueDate" | "read">>(items: readonly T[], hidden: ReadonlySet<string>): T[] {
  return hidden.size ? items.filter((item) => !item.read || !hidden.has(noticeKey(item))) : [...items];
}

/**
 * Påminn om 7 dagar (2026-12-21): a person puts off a notice that requires action. It is left out of that person's list, bell, mail
 * and push for seven days and then stands there again. The mark is the person's own (channel SNOOZED), so nothing changes for anyone
 * else and the thing itself is never solved by it; solved in the meantime there is no notice to come back. A notice that becomes more
 * pressing has a new key (`noticeKey`) and comes back at once. The company is part of the stored key: a notice about a person has the
 * same id in every company that person belongs to.
 */
export const NOTICE_SNOOZED_CHANNEL = "SNOOZED";
export const SNOOZE_DAYS = 7;
export const SNOOZE_LABEL = `Påminn om ${SNOOZE_DAYS} dagar`;
export const SNOOZE_REFUSED = "Den här notisen går inte att skjuta upp.";
const SNOOZE_MS = SNOOZE_DAYS * 86_400_000;
/** Marks made after this still hold. */
export const snoozeSince = (now: Date) => new Date(now.getTime() - SNOOZE_MS);
export const snoozedUntil = (from: Date) => new Date(from.getTime() + SNOOZE_MS);
export const snoozeKey = (organizationId: string, item: Parameters<typeof noticeKey>[0]) => `${organizationId}|${noticeKey(item)}`;

/**
 * What may be put off, by name: a new kind of notice cannot until it is added here. A reported obstacle, planned work an absence touches,
 * a job or a form that is Behöver åtgärdas (also a group's job nobody has taken) and a suggestion or level for a competence card.
 * Never what is urgent or concerns safety, an account, payment or pay: an Akut order, a machine alarm, a fault report, Akut från ronden,
 * a deviation, a risk assessment, the self-inspection programme, an ended agreement, the trial, a server or a month's time.
 */
export function canSnooze(item: Pick<TaskNotification, "id" | "kind" | "urgent" | "needsAction" | "read">) {
  if (item.read || item.urgent || !item.needsAction) return false;
  if (item.kind === "OBSTACLE" || item.id.startsWith(ABSENCE_CONFLICT_PREFIX)) return true;
  if (item.id.startsWith("self-inspection:card-suggestion:") || item.id.startsWith("self-inspection:card-level:")) return true;
  return (item.kind === "WORK_ORDER" || item.kind === "FORM") && ["WORK_ORDER:", "FORM:", UNTAKEN_PREFIX].some((prefix) => item.id.startsWith(prefix));
}

/** Leaves out what the person has put off; `snoozed` holds the keys whose seven days have not passed. */
export const withoutSnoozed = <T extends TaskNotification>(items: readonly T[], snoozed: ReadonlySet<string>, organizationId: string): T[] =>
  items.filter((item) => !canSnooze(item) || !snoozed.has(snoozeKey(organizationId, item)));

/** Marks read rows from the person's stored marks; `unread`, what the person marked as unread again, wins over both. */
export function withReadMarks(items: readonly TaskNotification[], marks: ReadonlySet<string>, unread: ReadonlySet<string> = NO_KEYS): TaskNotification[] {
  if (!marks.size && !unread.size) return [...items];
  return items.map((item) => {
    const key = noticeKey(item);
    if (unread.has(key)) return item.read ? { ...item, read: false } : item;
    return !item.read && marks.has(key) ? { ...item, read: true } : item;
  });
}
const NO_KEYS: ReadonlySet<string> = new Set();

/**
 * Oläst and Läst are filters, as in an inbox (2026-12-22: "Oläst, läst och alla sorterar inte"): Oläst shows only what is unread
 * and Läst only what is read, also right after a row was opened or marked on this visit. Alla shows both, and there a row keeps its place.
 */
export function inState<T extends { read?: boolean }>(items: readonly T[], state: NotificationState, /** Stays whatever it is (put off, with Ångra). */ keep: (item: T) => boolean = () => false): T[] {
  return state === "all" ? [...items] : items.filter((item) => keep(item) || (state === "read" ? Boolean(item.read) : !item.read));
}

/**
 * The figures on Oläst, Läst and Alla at once after a change on this visit, before the server's next answer: `shown` is the server's
 * last answer, `changed` what the person made read (true) or unread (false) since, `removed` what they took away. A row the server
 * already answers as changed counts as it is, so a figure never moves twice.
 */
export function statesAfter(states: Readonly<Record<NotificationState, number>>, shown: readonly { id: string; read?: boolean }[], changed: Readonly<Record<string, boolean>>, removed: readonly string[]): Record<NotificationState, number> {
  const next = { ...states };
  for (const item of shown) {
    if (removed.includes(item.id)) { next.all--; if (item.read) next.read--; else next.unread--; continue; }
    const read = changed[item.id];
    if (read === undefined || read === Boolean(item.read)) continue;
    if (read) { next.unread--; next.read++; } else { next.unread++; next.read--; }
  }
  return { unread: Math.max(0, next.unread), read: Math.max(0, next.read), all: Math.max(0, next.all) };
}

/**
 * Förhandsvisning (2026-12-21): a notice has no page of its own, so the list's own address with the notice is what a row opens
 * beside the list (lib/workflow/app-feel.ts `notices`). Öppna in the pane goes to the thing itself.
 */
export const noticePreviewHref = (id: string) => `/?view=notifications&notice=${encodeURIComponent(id)}`;
export const noticePreviewId = (href: string) => new URL(href, "http://local").searchParams.get("notice") ?? "";

/** What a notice is about, from its address: what another list's own pane can show, and else null. */
export function noticeSubject(href: string): { type: "work-order" | "task" | "quote" | "news"; id: string } | null {
  let params: URLSearchParams;
  try { const url = new URL(href, "http://local"); if (url.origin !== "http://local") return null; params = url.searchParams; } catch { return null; }
  const view = params.get("view"), of = (name: string) => params.get(name) ?? "";
  if (view === "workflow_task" && of("taskId")) return { type: of("taskType") === "WORK_ORDER" ? "work-order" : "task", id: of("taskId") };
  if (view === "quote" && of("quoteId")) return { type: "quote", id: of("quoteId") };
  if (view === "news" && of("post")) return { type: "news", id: of("post") };
  return null;
}

/**
 * The rows with those that have been shown beside the list, or put off, on this visit: they keep their place although the server's list
 * no longer has them (read, put off), so no row moves under the pointer. `order`: the ids as they stood when the rows were kept.
 */
export function withHeldRows<T extends { id: string }>(rows: readonly T[], held: readonly T[], order: readonly string[]): T[] {
  const result = [...rows];
  for (const item of [...held].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))) {
    if (result.some((row) => row.id === item.id)) continue;
    const before = new Set(order.slice(0, Math.max(0, order.indexOf(item.id))));
    let at = -1;
    result.forEach((row, index) => { if (before.has(row.id)) at = index; });
    result.splice(at + 1, 0, item);
  }
  return result;
}
