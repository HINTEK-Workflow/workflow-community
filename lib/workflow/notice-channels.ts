import { z } from "zod";
import type { TaskNotification } from "@/lib/workflow/task-notifications";
import { COLLEAGUE_NOTE_ID_PREFIX } from "@/lib/workflow/team-notice";

/**
 * Notiser per e-post och push (2026-10-07): the reminders the bell already shows can also be sent as e-mail and as
 * web push – per person, opt-in, never prefilled. The bell itself is always on. A person picks the channels and which
 * kinds of notice they want; a member only ever gets their own, an admin the team's, because the notices are computed by
 * the bell's own rules (lib/workflow/task-notifications-server.ts). Pure: kinds, keys and selection; the sending is in
 * lib/workflow/notice-delivery.ts.
 */
export const NOTICE_KINDS = [
  { key: "DEADLINES", label: "Förfallna och snart förfallande uppgifter", description: "Arbetsordrar, riskbedömningar och protokoll vars sista datum närmar sig eller har passerat." },
  { key: "ACTION", label: "Uppgifter som behöver åtgärdas", description: "Uppgifter vars status är Behöver åtgärdas." },
  // Fas 1B (2026-10-08): a new kind, so it is off for everyone until they choose it (nothing is switched on for them).
  { key: "ASSIGNED", label: "Uppgifter som tilldelas dig", description: "När någon annan gör dig ansvarig för en arbetsorder eller annan uppgift." },
  // Plan 1M (2026-10-11): a new kind, off for everyone until they choose it.
  { key: "OBSTACLES", label: "Hinder i arbetet", description: "När någon rapporterar hinder på en arbetsorder eller ett projekt som du ansvarar för." },
  // Användartest 2026-10-31: a new kind, off for everyone until they choose it.
  { key: "TEAM", label: "Teamet: bokningar, frånvaro och tid", description: "När någon bokar dig eller tar bort dig från en bokning, lägger in eller tar bort frånvaro, eller när en månads tid skickas in, tillbaka eller godkänns." },
  // Kommentarer (beslut 14, 2026-11-01): a new kind, off for everyone until they choose it.
  { key: "COMMENTS", label: "Kommentarer", description: "När någon nämner dig med @namn, eller skriver på något du följer." },
  { key: "URGENT", label: "Akuta arbetsordrar", description: "Öppna arbetsordrar som är markerade Akut." },
  { key: "ROUNDS", label: "Driftronder", description: "Ronder som ska göras i dag eller har missats." },
  { key: "FOLLOW_UP", label: "Uppföljning av avvikelser", description: "När en arbetsorder som skapats från en avvikelse är färdigställd och protokollet ska följas upp." },
  // Offert per e-post, steg E (2026-10-09): a new kind, off for everyone until they choose it.
  { key: "QUOTES", label: "Svar på offerter", description: "När en kund accepterar eller avböjer en offert via länken i e-posten." },
  // Neutral since 2026-11-28: the deviation log's reminders come here also for a company without an egenkontrollprogram.
  { key: "SELF_INSPECTION", label: "Avvikelser, kompetens och kalibrering", description: "Avvikelser som behöver åtgärd, kompetens och kalibrering som går ut, och egenkontrollprogrammets översyn och nya versioner när företaget har ett." },
  // S4 (2026-10-20): company admins who never saved their choices get it; for others it is off until they pick it.
  { key: "MACHINE_ALARM", label: "Maskinlarm", description: "När ett maskinlarm gett en automatisk arbetsorder, eller ett förslag väntar på godkännande. Du kan kvittera med Jag tar den." },
  // Nyheter (2026-11-21): a new kind, off for everyone until they choose it; the bell shows the news anyway.
  { key: "NEWS", label: "Nyheter", description: "När företaget publicerar en nyhet under Mer › Nyheter." },
  { key: "NEWSLETTER_DRAFT", label: "Veckobrev att godkänna", description: "Bara för systemadministratören: ett veckobrev väntar på godkännande." },
  // Serveruppdateringar (2026-10-25): a new kind, off until chosen; the bell shows it to the superadmin anyway.
  { key: "SERVER_UPDATES", label: "Serveruppdateringar", description: "Bara för systemadministratören: säkerhetsuppdateringar eller omstart som väntat mer än tre dagar, eller avstängda automatiska uppdateringar." },
  // Ärenden (2026-12-03, Cloud only): the short mail about the person's own issues. On from the start (DEFAULT_ON_KINDS), the
  // person may turn it off; the bell always shows the change. The mail is sent by the issues' own job (ee/reports/issue-sync.ts).
  { key: "ISSUE_UPDATES", label: "Mina ärenden", description: "Ett kort mejl när ett ärende du skickat får ny status eller ett svar, även när E-post ovan är av. På från början. Klockan visar det alltid." },
  // Felrapporter (2026-11-13): a new kind, off until chosen; the bell shows it to the superadmin anyway.
  { key: "ISSUE_REPORTS", label: "Felrapporter och förslag", description: "Bara för systemadministratören: när någon skickar Rapportera fel eller förslag." },
] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number]["key"];
export const NOTICE_KIND_KEYS = NOTICE_KINDS.map((kind) => kind.key) as [NoticeKind, ...NoticeKind[]];
/** SMS (2026-12-01): the third channel, through the company's own provider key (lib/sms/settings.ts). */
export const NOTICE_CHANNELS = ["EMAIL", "PUSH", "SMS"] as const;
export type NoticeChannel = (typeof NOTICE_CHANNELS)[number];

/** The kinds a person may choose: the product kinds only for the installation's superadmin. */
const PRODUCT_KINDS = new Set<string>(["NEWSLETTER_DRAFT", "SERVER_UPDATES", "ISSUE_REPORTS"]);
/** The kinds only an installation with the page Ärenden has (the commercial part; Community has neither page nor mail). */
const ISSUE_KINDS = new Set<string>(["ISSUE_UPDATES"]);
export const availableNoticeKinds = (options: { superadmin: boolean; /** The installation has Ärenden (ISSUES_VIEW in @ee/present). */ issues?: boolean }) =>
  NOTICE_KINDS.filter((kind) => (!PRODUCT_KINDS.has(kind.key) || options.superadmin) && (!ISSUE_KINDS.has(kind.key) || Boolean(options.issues)));

/**
 * Kinds that are on until the person turns them off (Mina ärenden, 2026-12-03: "på från början, går att stänga av"). The
 * stored list keeps every other kind as chosen; a default-on kind is stored only when it is turned off, as its off mark, so a
 * person who saved their choices before the kind existed has it on too.
 */
export const DEFAULT_ON_KINDS: readonly NoticeKind[] = ["ISSUE_UPDATES"];
export const kindOffMark = (kind: NoticeKind) => `${kind}:av`;
/** The chosen kinds as the settings show them: the stored ones, and each default-on kind that is not turned off. */
export function chosenNoticeKinds(stored: unknown, allowed: readonly NoticeKind[] = NOTICE_KIND_KEYS): NoticeKind[] {
  const raw: unknown[] = Array.isArray(stored) ? stored : [];
  return normalizeNoticeKinds([...raw, ...DEFAULT_ON_KINDS.filter((kind) => !raw.includes(kindOffMark(kind)))], allowed);
}
/** What is stored for the chosen kinds: the ordinary kinds chosen, and the off mark of each offered default-on kind not chosen. */
export function storedNoticeKinds(chosen: readonly NoticeKind[], offered: readonly NoticeKind[]): string[] {
  const plain = normalizeNoticeKinds(chosen, chosen).filter((kind) => !DEFAULT_ON_KINDS.includes(kind));
  return [...plain, ...DEFAULT_ON_KINDS.filter((kind) => offered.includes(kind) && !chosen.includes(kind)).map(kindOffMark)];
}
/** Whether the person wants the mail about their own issues: yes, unless they turned Mina ärenden off (no row at all is yes). */
export const issueMailWanted = (stored: readonly string[] | null | undefined) => !(stored ?? []).includes(kindOffMark("ISSUE_UPDATES"));

/** What a person saves: nothing is on until they say so (an empty list means no kind). */
export const noticePreferenceInput = z.object({
  email: z.boolean(),
  kinds: z.array(z.enum(NOTICE_KIND_KEYS)).max(NOTICE_KIND_KEYS.length),
  /** Integrationsmotorn E6: maskinlarm även på natten (20–06), när företaget valt dygnet runt. Utelämnat = oförändrat. */
  machineAlarmNight: z.boolean().optional(),
  /** "Kräver åtgärd" med e-post och push (beslut 4): på från början, personen kan stänga av. Utelämnat = oförändrat. */
  requiredNotices: z.boolean().optional(),
  /** SMS (2026-12-01): the person's own yes to SMS for the chosen kinds, where the company allows it. Utelämnat = oförändrat. */
  sms: z.boolean().optional(),
});
export type NoticePreferenceInput = z.infer<typeof noticePreferenceInput>;
export const MACHINE_ALARM_NIGHT_LABEL = "Även på natten (20–06)";
export const MACHINE_ALARM_NIGHT_HINT = "Bara när företaget har valt maskinlarm dygnet runt. Annars kommer nattens larm i morgonlistan efter kl. 06.";

/** Stored kinds as known kinds, in the order of the list, each once (an unknown or no longer offered one is dropped). */
export function normalizeNoticeKinds(raw: unknown, allowed: readonly NoticeKind[] = NOTICE_KIND_KEYS): NoticeKind[] {
  const wanted = new Set(Array.isArray(raw) ? raw : []);
  return NOTICE_KIND_KEYS.filter((kind) => wanted.has(kind) && allowed.includes(kind));
}

/** Which kinds a notice belongs to; a task can be both overdue and in need of action, so it can belong to several. */
export function noticeKindsOf(item: Pick<TaskNotification, "kind" | "urgent" | "deadline" | "needsAction"> & { id?: string }): NoticeKind[] {
  // Notis till en kollega (2026-12-13, lib/workflow/team-notice.ts COLLEAGUE_NOTE_ID_PREFIX): only in the bell. It belongs to no
  // kind, so it is never sent by e-mail, push or SMS, whatever the recipient has chosen.
  if (item.id?.startsWith(COLLEAGUE_NOTE_ID_PREFIX)) return [];
  if (item.kind === "NEWSLETTER_DRAFT") return ["NEWSLETTER_DRAFT"];
  if (item.kind === "SERVER_UPDATES") return ["SERVER_UPDATES"];
  if (item.kind === "ISSUE_REPORT") return ["ISSUE_REPORTS"];
  if (item.kind === "ISSUE_UPDATE") return ["ISSUE_UPDATES"];
  if (item.kind === "FOLLOW_UP") return ["FOLLOW_UP"];
  if (item.kind === "ASSIGNED") return ["ASSIGNED"];
  if (item.kind === "MACHINE_ALARM") return ["MACHINE_ALARM"];
  if (item.kind === "OBSTACLE") return ["OBSTACLES"];
  if (item.kind === "TEAM") return ["TEAM"];
  if (item.kind === "COMMENT") return ["COMMENTS"];
  if (item.kind === "NEWS") return ["NEWS"];
  if (item.kind === "QUOTE") return ["QUOTES"];
  if (item.kind === "ROUND") return ["ROUNDS"];
  if (item.kind === "SELF_INSPECTION") return ["SELF_INSPECTION"];
  const kinds: NoticeKind[] = [];
  if (item.urgent) kinds.push("URGENT");
  if (item.deadline) kinds.push("DEADLINES");
  if (item.needsAction) kinds.push("ACTION");
  return kinds;
}

export type NoticeStage = "urgent" | "overdue" | "soon" | "action" | "other";

/** A notice about planned work an absence touches (Frånvarokrock); its id ends with the absence. */
export const ABSENCE_CONFLICT_PREFIX = "ABSENCE_CONFLICT:";

/** How pressing a notice is now; a notice that becomes more pressing (soon → overdue) is a new notice to send. */
export function noticeStage(item: Pick<TaskNotification, "urgent" | "deadline" | "needsAction">): NoticeStage {
  if (item.urgent) return "urgent";
  if (item.deadline === "OVERDUE") return "overdue";
  if (item.deadline === "DUE_SOON") return "soon";
  return item.needsAction ? "action" : "other";
}

/**
 * The key a notice is sent once under, per person and channel: what it is about, how pressing it is and its date. The
 * same task due soon and later overdue are two notices (a person who was told it was due soon is told when it is late),
 * and a changed date is a new one; the same notice is never sent twice.
 */
export const noticeKey = (item: Pick<TaskNotification, "id" | "urgent" | "deadline" | "needsAction" | "dueDate">) =>
  // An assignment is told once per assignment (its id carries the time); a changed date is not a new assignment. An absence
  // conflict is told once per absence: its date is the first job left, which moves day by day as the absence goes on.
  item.id.startsWith(ABSENCE_CONFLICT_PREFIX) || item.id.startsWith("ASSIGNED:") || item.id.startsWith("MACHINE_ALARM:") || item.id.startsWith("QUOTE:") || item.id.startsWith("OBSTACLE:") || item.id.startsWith("ROUND_NOT_DONE:") || item.id.startsWith("ROUND_FOLLOW_UP:") || item.id.startsWith("TEAM:") || item.id.startsWith("COMMENT:") || item.id.startsWith("NEWS:") ? item.id : `${item.id}|${noticeStage(item)}|${item.dueDate}`;

/**
 * The notices to send now over one channel: those of a kind the person chose and that were not sent before. Nothing is
 * chosen by default, so a person without kinds gets nothing.
 */
export function noticesToSend<T extends Pick<TaskNotification, "id" | "kind" | "urgent" | "deadline" | "needsAction" | "dueDate">>(items: readonly T[], kinds: readonly NoticeKind[], sent: ReadonlySet<string>, /** Goes whatever the kinds: "Kräver åtgärd" from the start (beslut 4). */ always?: (item: T) => boolean): T[] {
  if (!kinds.length && !always) return [];
  const chosen = new Set<NoticeKind>(kinds);
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!noticeKindsOf(item).some((kind) => chosen.has(kind)) && !always?.(item)) return false;
    const key = noticeKey(item);
    if (sent.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The notice's state in words, for the e-mail line and the push text. */
export function noticeStateText(item: Pick<TaskNotification, "kind" | "urgent" | "deadline" | "needsAction" | "dueDate" | "assignedBy" | "decision" | "machineAlarm"> & { id?: string }, today: string) {
  if (item.kind === "QUOTE") return item.decision === "ACCEPTED" ? "Accepterad av kunden" : "Avböjd av kunden";
  if (item.kind === "NEWSLETTER_DRAFT") return "Väntar på godkännande";
  if (item.kind === "SERVER_UPDATES") return `Sedan ${item.dueDate}`;
  if (item.kind === "ISSUE_REPORT") return `Skickad ${item.dueDate}`;
  if (item.kind === "ISSUE_UPDATE") return `Ändrat ${item.dueDate}`;
  if (item.kind === "ASSIGNED") return `Tilldelad dig${item.assignedBy ? ` av ${item.assignedBy}` : ""}${item.dueDate ? `, klart senast ${item.dueDate}` : ""}`;
  if (item.kind === "MACHINE_ALARM") return item.machineAlarm?.taskId === null ? "Förslag väntar på godkännande" : "Automatisk arbetsorder, ingen ansvarig";
  if (item.kind === "OBSTACLE") return `Hinder rapporterat${item.assignedBy ? ` av ${item.assignedBy}` : ""}`;
  if (item.kind === "TEAM") return item.needsAction ? "Väntar på dig" : "Händelse i teamet";
  // Never the comment's text in a mail or on a lock screen: who wrote, and the person opens the job to read it.
  if (item.kind === "COMMENT") return `Kommentar${item.assignedBy ? ` av ${item.assignedBy}` : ""}`;
  // Nyheter (2026-11-21): who published it; the text is read in the app.
  if (item.kind === "NEWS") return `Nyhet${item.assignedBy ? ` från ${item.assignedBy}` : ""}`;
  if (item.kind === "FOLLOW_UP") return "Följ upp avvikelsen";
  // Ej utfört (2026-10-28): someone recorded that a round's occurrence will not be done (lib/workflow/round-outcome.ts).
  if (item.kind === "ROUND" && item.id?.startsWith("ROUND_NOT_DONE:")) return `Ej utfört (${item.dueDate})${item.assignedBy ? ` – markerat av ${item.assignedBy}` : ""}`;
  if (item.kind === "ROUND") return item.deadline === "OVERDUE" ? `Missad rond (${item.dueDate})` : "Ska göras i dag";
  if (item.urgent) return "Akut arbetsorder";
  if (item.deadline === "OVERDUE") return `Förfallen (${item.dueDate})`;
  if (item.deadline === "DUE_SOON") return item.dueDate === today ? "Förfaller i dag" : `Klart senast ${item.dueDate}`;
  if (item.needsAction) return "Behöver åtgärdas";
  return "";
}

/** The search over the notice kinds (2026-12-14; Mina inställningar and the company's events): every word in the name or the text. */
export function findNoticeKinds<K extends { label: string; description: string }>(kinds: readonly K[], query: string): K[] {
  const words = query.toLocaleLowerCase("sv-SE").split(/\s+/).filter(Boolean);
  return kinds.filter((kind) => { const text = `${kind.label} ${kind.description}`.toLocaleLowerCase("sv-SE"); return words.every((word) => text.includes(word)); });
}
