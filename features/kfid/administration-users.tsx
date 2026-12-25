"use client";
import { reportSettingsFacts } from "@/features/workflow/settings-facts";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Clock, History, LayoutGrid, Mail, MailPlus, PauseCircle, Pencil, PlayCircle, RotateCw, Save, ShieldCheck, Trash2, UserCog, UserPlus, UserRound, UserX } from "lucide-react";
import { AreaIcon } from "@/components/area-icon";
import { useEntryState } from "@/components/history-nav";
import { RowChevron } from "@/components/row-chevron";
import { ListPreviewPane } from "@/components/list-preview-pane";
import { useNativeTopBar } from "@/components/native/top-bar";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { ListSplit, type ListSplitPane } from "@/components/list-split";
import { usePreview } from "@/features/previews/register-previews";
import { LIST_OPEN_COLUMN, ListCard, ListCardGrid, ListFilterBar, ListTable, ListTableLink, useListPrefs } from "@/components/list-filter-bar";
import { PageBackButton, PageHeader, usePageTrail } from "@/components/page-shell";
import { DelayedSkeleton, RowsSkeleton } from "@/components/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { indicatorBadge, type IndicatorTone } from "@/features/workflow/indicator-tone";
import { ActivityLogPanel } from "@/features/workflow/activity-log";
import { AdvancedFold, SettingsPart, useRollToPart, useSettingsOpenPart } from "@/features/workflow/section-tabs";
import { ListPreviewProvider } from "@/components/list-preview";
import { useLoadEffect } from "@/lib/use-load-effect";
import { formatSwedish } from "@/lib/swedish-time";
import { clientExtensions } from "@ee/client";
import type { CloudSeatChange } from "@/lib/extensions/types";
import { applyWorkflowPermissionToggle, noWorkflowPermissionProfile, normalizeWorkflowPermissionProfile, workflowPermissionMatrix, workflowPermissionPresets, type WorkflowPermissionGrant, type WorkflowPermissionProfile, type WorkflowPermissionSubject } from "@/lib/workflow/permissions";
import { invitationStatus, memberStatus, USER_FILTER_LABEL, USER_FILTERS, USER_SORT_OPTIONS, USER_SORTS, USER_STATUS_LABEL, USERS_HREF, userListHref, userRoleLabel, type UserFilter, type UserListItem, type UserStatus } from "@/lib/workflow/users-list";
import type { PagedList } from "@/lib/paged-list";
import { usePagedList } from "./use-paged-list";
import { readWorkView, WORK_VIEW_DESCRIPTION, WORK_VIEW_LABEL, WORK_VIEWS, type WorkView } from "@/lib/workflow/work-view";
import { normalizeWorkAreas, profileRightsStep, readWorkProfile, suggestedRights, WORK_PROFILE, type WorkProfile } from "@/lib/workflow/work-profile";
import { workProfileHint, WorkProfileOptions, WorkProfileTitleSearch } from "./work-profile-options";
import { api } from "./api";
import { useConfirm } from "./confirm";
import { DialogPage } from "./dialog-page";
import { CardColumns } from "@/components/card-columns";
import { DangerZone, DialogActions, Empty, Field, Panel, ShowMore } from "./ui";
import { listMarksHead, MarkBox, MarkedButton, markFirst, markOne, MarkRow } from "@/components/list-marks";
import { markedNames, useListMarks } from "./use-list-marks";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { announceRemoved } from "@/lib/workflow/shell-events";
import { WorkGroupsPanel } from "./work-groups-panel";

/**
 * Användare (2026-10-31, som Kunder; a tab of Inställningar since 2026-11-02). The list has the shared filter bar
 * (chips, search, sort, Rader | Kort) with the members and the invitations in one list; a row opens the person's or the
 * invitation's own page with cards (`&person=<userId>`, `&invitation=<id>`). Säkerhet and Administrationshistorik follow
 * under the list. The menu and these pages are presentation: /api/administration checks every call.
 */
type Member = {
  id: string;
  role: string;
  canDeleteControls: boolean;
  workflowPermissions: unknown;
  isActive: boolean;
  user: { id: string; name: string | null; email: string; isActive: boolean };
};
type Invitation = {
  id: string;
  email: string;
  name: string;
  role: string;
  canDeleteControls: boolean;
  workflowPermissions: unknown;
  status: "PREPARED" | "PENDING";
  expiresAt: string | null;
  sentAt: string | null;
  createdAt: string;
};
/**
 * The company the person administers. Visa fler (2026-12-06): the members and the invitations are not part of it any more – the list
 * reads them a page at a time (`part=users`), a person's or an invitation's page reads that one (`part=person`, `part=invitation`)
 * and Grupper the active people (`part=people`).
 */
type Company = { id: string; name: string; profile?: { workAreas?: unknown } | null };
/** A page of the list: the rows, the next page, the count the list goes towards and the chips' counts, all from the server. */
type UsersAnswer = PagedList<UserListItem> & { total: number; counts: Record<UserFilter, number> };
type Data = {
  organizations: Company[];
  activeOrganizationId: string | null;
  invitationDeliveryEnabled: boolean;
};

const SUBJECT_LABEL: Partial<Record<WorkflowPermissionSubject, string>> = {
  projects: "Projekt", kfid: "Kontroll före idrifttagning", "work-order": "Arbetsorder", forms: "Formulär", "form-builder": "Bygga formulär", "risk-assessment": "Riskbedömning",
  catalogue: "Artiklar och priser", "staff-register": "Personalliggare", quotes: "Offerter", team: "Teamet", economy: "Ekonomi", maintenance: "Underhåll", invoicing: "Fakturera", boards: "Tavlor", screens: "Skärmar",
};
const subjectLabel = (subject: WorkflowPermissionSubject) => SUBJECT_LABEL[subject] ?? "Kundregister";
const ACTION_LABEL: Record<string, string> = { read: "Läsa", create: "Skapa", edit: "Redigera", complete: "Färdigställa", reopen: "Återöppna", report: "Rapportera", archive: "Arkivera", publish: "Publicera" };
// Personalliggare: everyone who may read the project checks themselves in; these two are the extra rights.
// Teamet and Ekonomi (2026-10-28): one read right each; the label says what it opens.
const actionLabel = (subject: WorkflowPermissionSubject, action: string) =>
  subject === "invoicing" ? (action === "read" ? "Se fakturor" : "Utfärda, kreditera, skicka och markera betald")
    : subject === "boards" ? (action === "read" ? "Se tavlor" : action === "edit" ? "Skapa och ändra" : "Publicera till skärmar och länkar")
    : subject === "screens" ? (action === "read" ? "Se skärmarna" : "Koppla, ändra och spärra")
    // Bygga formulär (2026-11-26): one right; filling in forms is still Formulär.
    : subject === "form-builder" ? "Skapa, ändra, importera och publicera formulär"
    : subject === "team" ? "Belastning, tid, projektläge och statistik"
    : subject === "economy" ? "Ekonomisk sammanställning. Belopp visas bara med rätt att se priser."
    : subject === "staff-register" ? (action === "read" ? "Kontrollvy och export" : "Registrera och rätta andra")
    : ACTION_LABEL[action] ?? action;
const sameGrants = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((grant) => b.includes(grant));

/** Användare, Roll, Status and the arrow, from the table's own 42 rem. */
const USERS_GRID = "@2xl:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_7rem_1rem]";
const STATUS_TONE: Record<UserStatus, IndicatorTone> = { active: "success", paused: "neutral", inactive: "neutral", prepared: "neutral", sent: "info" };
const StatusBadge = ({ status }: { status: UserStatus }) => <Badge variant="outline" className={indicatorBadge(STATUS_TONE[status])} data-testid="user-status">{USER_STATUS_LABEL[status]}</Badge>;
const UserIcon = ({ kind }: { kind: UserListItem["kind"] }) => <AreaIcon area="admin" icon={kind === "invitation" ? Mail : UserRound} />;

/** One fact of a card: its name over the value. */
function Fact({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-sm" data-testid={testId}>{children}</dd></div>;
}

export function UsersAdministration({ notify, personId, log = null, local = false, children }: {
  notify: (text: string, error?: boolean) => void;
  /** Whose list choices are remembered on this device. */
  personId: string;
  /** Administrationshistorik: folded, open (the address asked for it), or not shown (Local). */
  log?: "open" | "folded" | null;
  /** A company in Local (one person, one file): Bjud in is grey with its reason, as the guide says (resa 2026-11-06). */
  local?: boolean;
  /** Shown after the list: the company's security. */
  children?: ReactNode;
}) {
  const router = useRouter();
  const openPart = useSettingsOpenPart();
  const params = useSearchParams();
  const personParam = params.get("person");
  const native = useNativeMode();
  const invitationParam = params.get("invitation");
  const pageOpen = Boolean(personParam || invitationParam);
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [leaving, setLeaving] = useState(false);
  const [confirmCard, confirmElement] = useConfirm();
  const blankMember = () => ({
    name: "",
    email: "",
    role: "MEMBER",
    canDeleteControls: false,
    workflowPermissions: noWorkflowPermissionProfile() as WorkflowPermissionProfile,
    workProfile: null as WorkProfile | null,
    workView: null as WorkView | null,
    workViewReset: false,
  });
  const [editingMember, setEditingMember] = useState(false),
    [editingInvitation, setEditingInvitation] = useState(false),
    // Bjud in (UX-granskningen C3, 2026-10-22): the invitation and the change of a person are a page of their own.
    [inviteOpen, setInviteOpen] = useState(false),
    // Ingen åtkomst is a choice of its own (2026-12-23): an invitation is not sent before somebody has said what the person may do.
    [noneChosen, setNoneChosen] = useState(false),
    [member, setMember] = useState(blankMember);
  const [query, setQuery] = useEntryState("users.q", "");
  const [filter, setFilter] = useEntryState<UserFilter>("users.filter", "all");
  const prefs = useListPrefs("users", personId, { sorts: USER_SORTS });
  // Moves when something was changed here: the list, the open page and Grupper read again.
  const [revision, setRevision] = useState(0);
  const load = useCallback(async () => {
    try {
      setData(await api<Data>("/api/administration"));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useLoadEffect(load);
  const refresh = useCallback(async () => { setRevision((value) => value + 1); await load(); }, [load]);
  // Administrationshistorik from an address (?section=log): the page rolls there, as on the tabs' pages.
  useRollToPart(pageOpen ? null : params.get("section"), "administration");
  // Användare shows the company the person works in.
  const members = data?.organizations.find((o) => o.id === data.activeOrganizationId) ?? null;
  // The same + as every list on the phone (2026-12-24).
  const mayInvite = !data || Boolean(members);
  useNativeTopBar(native && !pageOpen && !inviteOpen ? { title: "Användare", add: data && mayInvite && !local ? { label: "Bjud in", onClick: startInvite, testId: "invite-open" } : null } : null);
  // Visa fler (2026-12-06): the list a page at a time from the server, with the chip, the search and the sort; a new choice is a
  // new list from its first page. Nothing is read while a person's or an invitation's page is open.
  const list = usePagedList<UserListItem, UsersAnswer>(pageOpen ? null : userListHref({ filter, q: query, sort: prefs.sort }), { keyOf: (item) => `${item.kind}-${item.id}`, delayMs: query ? 250 : 0 });
  // The settings list's status line reads the number of users from what this list has read (no request of its own).
  const allCount = list.data?.counts?.all;
  useEffect(() => { if (allCount !== undefined) reportSettingsFacts({ users: allCount }); }, [allCount]);
  const reloadList = list.reload;
  useEffect(() => { if (revision) void reloadList(); }, [revision, reloadList]);
  // The person's or the invitation's own page reads that one alone (404: it is not in this company, or it is gone).
  const openKey = personParam ? `person:${personParam}` : invitationParam ? `invitation:${invitationParam}` : "";
  const [opened, setOpened] = useState<{ key: string; member: Member | null; invitation: Invitation | null } | null>(null);
  useEffect(() => {
    if (!openKey) return;
    let active = true;
    const [part, id] = [personParam ? "person" : "invitation", personParam ?? invitationParam ?? ""];
    api<{ member?: Member; invitation?: Invitation }>(`/api/administration?part=${part}&id=${encodeURIComponent(id)}`, { cache: "no-store" }).then(
      (answer) => { if (active) setOpened({ key: openKey, member: answer.member ?? null, invitation: answer.invitation ?? null }); },
      (cause: unknown) => { if (!active) return; if ((cause as { status?: number }).status === 404) setOpened({ key: openKey, member: null, invitation: null }); else setError((cause as Error).message); },
    );
    return () => { active = false; };
  }, [openKey, personParam, invitationParam, revision]);
  const openRead = Boolean(openKey && opened?.key === openKey);
  const openMember = openRead ? opened!.member : null;
  const openInvitation = openRead ? opened!.invitation : null;
  // Grupper (2026-12-04) chooses among the active people, read on their own.
  const [people, setPeople] = useState<{ id: string; name: string }[] | null>(null);
  const companyId = members?.id ?? null;
  useEffect(() => {
    if (!companyId || local || pageOpen) return;
    let active = true;
    api<{ people: { id: string; name: string }[] }>("/api/administration?part=people", { cache: "no-store" }).then((answer) => { if (active) setPeople(answer.people); }, () => { if (active) setPeople([]); });
    return () => { active = false; };
  }, [companyId, local, pageOpen, revision]);
  const openName = openMember ? openMember.user.name || openMember.user.email : openInvitation ? openInvitation.name || openInvitation.email : "";
  usePageTrail(openName ? { heading: openName } : {});

  async function perform(input: unknown, message: string) {
    setBusy(true);
    try {
      const result = await api<{ tierNotice?: string } | null>("/api/administration", { method: "POST", body: JSON.stringify(input) });
      // Prissteg (2026-11-20): an invitation that takes the company past its price step adds one line; nothing is blocked.
      notify(result?.tierNotice ? `${message} ${result.tierNotice}` : message);
      await refresh();
      return true;
    } catch (e) {
      notify((e as Error).message, true);
      return false;
    } finally {
      setBusy(false);
    }
  }
  /**
   * Stegbyte med besked (2026-12-06): before an invitation or a reactivation, what it does to the company's Cloud step. A move
   * up is shown in the shared confirmation card and made only on yes; above the last step it stops with the reason. Without ee/
   * (Community) the answer is always null and nothing is asked.
   */
  async function seatCheck(email: string, reactivate = false): Promise<{ go: boolean; apply: Extract<CloudSeatChange, { kind: "upgrade" }>["apply"] | null }> {
    setBusy(true);
    let change: CloudSeatChange | null;
    try {
      change = (await api<{ tierChange: CloudSeatChange | null }>("/api/administration", { method: "POST", body: JSON.stringify({ action: "invitation_preview", organizationId: members?.id, email, reactivate }) })).tierChange;
    } catch (e) {
      notify((e as Error).message, true);
      return { go: false, apply: null };
    } finally {
      setBusy(false);
    }
    if (!change) return { go: true, apply: null };
    if (change.kind === "quote") {
      notify(change.message, true);
      return { go: false, apply: null };
    }
    const yes = await confirmCard({ title: change.title, message: change.message, confirmLabel: change.confirmLabel });
    return yes ? { go: true, apply: change.apply } : { go: false, apply: null };
  }
  /**
   * Aktivera: a move up (confirmed in seatCheck) goes with the activation, and the server checks it again and makes it before the
   * person is activated (as an invitation does); without the yes the server refuses.
   */
  async function reactivate(m: { user: Pick<Member["user"], "email" | "isActive"> }) {
    if (!members) return false;
    const check = m.user.isActive ? await seatCheck(m.user.email, true) : { go: true, apply: null };
    if (!check.go) return false;
    return perform({ action: "member_status", organizationId: members.id, email: m.user.email, isActive: true, ...(check.apply ? { tierChange: check.apply } : {}) }, "Åtkomsten är aktiverad.");
  }
  /** An action that ends the open page: back to the list when it is done, and no "finns inte" on the way. */
  async function performAndLeave(input: unknown, message: string) {
    setLeaving(true);
    if (await perform(input, message)) router.replace(USERS_HREF);
    setLeaving(false);
  }
  // Radera personuppgifter (2026-10-03): the person is anonymised; protocols and history stay without the name.
  async function erasePerson(m: Member) {
    if (!members || !(await confirmCard({ title: "Radera personuppgifterna?", message: `${m.user.name || m.user.email}: namn och e-post ersätts med ”Borttagen användare”. Inloggning, kopplade Google-konton och appar och egna AI-konversationer raderas. Protokoll och historik behålls utan namnet. Fastställda versioner av egenkontrollprogrammet behåller namnet för spårbarheten. Kompetenskortet sparas i tre månader och raderas sedan. Du kan ta bort det tidigare under Egenkontroll. Har personen konto i ett annat företag tas personen bara bort härifrån. Det går inte att ångra.`, confirmLabel: "Radera personuppgifter", tone: "danger" }))) return;
    setLeaving(true);
    setBusy(true);
    try {
      const result = await api<{ anonymised: boolean }>("/api/erasure", { method: "POST", body: JSON.stringify({ action: "member", userId: m.user.id, organizationId: members.id }) });
      notify(result.anonymised ? "Personuppgifterna är raderade." : "Personen är borttagen ur företaget. Kontot finns kvar i ett annat företag.");
      await refresh();
      router.replace(USERS_HREF);
    } catch (cause) { notify((cause as Error).message, true); } finally { setBusy(false); setLeaving(false); }
  }
  function startInvite() {
    setEditingMember(false);
    setEditingInvitation(false);
    setMember(blankMember());
    setNoneChosen(false);
    setInviteOpen(true);
  }
  function editMembership(m: Member) {
    setEditingMember(true);
    setEditingInvitation(false);
    setInviteOpen(true);
    setMember({
      name: m.user.name || "",
      email: m.user.email,
      role: m.role === "OWNER" ? "ADMIN" : m.role,
      canDeleteControls: m.canDeleteControls,
      workflowPermissions: normalizeWorkflowPermissionProfile(m.workflowPermissions),
      workProfile: readWorkProfile(m.workflowPermissions)?.profile ?? null,
      workView: readWorkView(m.workflowPermissions)?.view ?? null,
      workViewReset: false,
    });
  }
  function editInvitation(invitation: Invitation) {
    setEditingMember(false);
    setEditingInvitation(true);
    setNoneChosen(false);
    setInviteOpen(true);
    setMember({
      name: invitation.name,
      email: invitation.email,
      role: invitation.role === "OWNER" ? "ADMIN" : invitation.role,
      canDeleteControls: invitation.canDeleteControls,
      workflowPermissions: normalizeWorkflowPermissionProfile(invitation.workflowPermissions),
      workProfile: readWorkProfile(invitation.workflowPermissions)?.profile ?? null,
      workView: readWorkView(invitation.workflowPermissions)?.view ?? null,
      workViewReset: false,
    });
  }

  /**
   * Yrkesprofil (2026-11-01): the choice fills in the work view. A new invitation gets the suggested rights while nothing else
   * is set; otherwise the admin is asked, so a later change of profile never changes what the person may do silently.
   */
  const rightsMissing = !editingMember && member.role === "MEMBER" && !member.workflowPermissions.grants.length && !noneChosen;
  async function chooseProfile(next: WorkProfile | null) {
    const step = profileRightsStep({ isNew: !editingMember && !editingInvitation, role: member.role, current: member.workflowPermissions.grants, previous: member.workProfile, next });
    setMember((m) => ({ ...m, workProfile: next, ...(next ? { workView: WORK_PROFILE[next].workView } : {}), ...(step === "fill" ? { workflowPermissions: suggestedRights(next!) } : {}) }));
    if (step !== "ask") return;
    const yes = await confirmCard({ title: "Vill du använda de föreslagna behörigheterna?", message: `${WORK_PROFILE[next!].label} föreslår: ${WORK_PROFILE[next!].rights.join(", ")}. Behåller du de nuvarande ändras inte vad personen får göra.`, confirmLabel: "Sätt föreslagna", cancelLabel: "Behåll nuvarande" });
    if (yes) setMember((m) => ({ ...m, workflowPermissions: suggestedRights(next!) }));
  }

  // Markera flera (2026-12-22, "Det raden redan kan"): only what a person's or an invitation's own page does – Pausa, Aktivera and
  // Ta bort medlem; Skicka and Återkalla inbjudan – through the same calls, one record at a time, so /api/administration decides every one
  // (an owner, the last administrator, a fresh sign-in) and says why it refused. Never one's own row: the server refuses a change to it.
  const marking = useListMarks({ items: list.items ?? [], idOf: (item) => item.id, nameOf: (item) => item.name,
    can: (item) => !local && Boolean(members) && !(item.kind === "member" && item.id === personId) });
  const marked = marking.marked;
  const waits = busy || marking.busy;
  const allMembers = marked.length > 0 && marked.every((item) => item.kind === "member");
  const allInvitations = marked.length > 0 && marked.every((item) => item.kind === "invitation");
  const emailOf = (id: string) => marked.find((item) => item.id === id)?.email ?? "";
  const administer = (input: Record<string, unknown>) => api("/api/administration", { method: "POST", body: JSON.stringify({ organizationId: members?.id, ...input }) });
  const names = markedNames(marked.map((item) => item.name));
  const pauseMarked = () => marking.run({ confirm: confirmCard, noun: ["medarbetare", "medarbetare"], done: ["pausad", "pausade"], after: refresh,
    // One is paused at once, as on the person's page; several are asked about first.
    question: marked.length > 1 ? { title: `Pausa ${marked.length} medarbetare?`, message: "Personerna kommer inte åt företaget förrän de aktiveras igen.", list: names, confirmLabel: "Pausa" } : undefined,
    work: (ids) => removeEach(ids, (id) => administer({ action: "member_status", email: emailOf(id), isActive: false })) });
  const removeMarked = () => marking.run({ confirm: confirmCard, noun: ["medarbetare", "medarbetare"], after: refresh,
    question: marked.length === 1 ? { title: "Ta bort medarbetaren?", message: "Personen förlorar åtkomsten till företaget. Kontroller och kunder behålls i företaget. Personens kompetenskort sparas i tre månader och raderas sedan. Du kan ta bort det tidigare under Egenkontroll.", confirmLabel: "Ta bort medlem", tone: "danger" }
      : { title: `Ta bort ${marked.length} medarbetare?`, message: "Personerna förlorar åtkomsten till företaget. Kontroller och kunder behålls i företaget. Personernas kompetenskort sparas i tre månader och raderas sedan. Du kan ta bort dem tidigare under Egenkontroll.", list: names, confirmLabel: "Ta bort medlemmarna", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => administer({ action: "member_remove", email: emailOf(id) })) });
  const sendMarked = () => marking.run({ confirm: confirmCard, noun: ["inbjudan", "inbjudningar"], done: ["skickad", "skickade"], after: refresh,
    work: (ids) => removeEach(ids, (id) => administer({ action: "invitation_send", invitationId: id })) });
  const revokeMarked = () => marking.run({ confirm: confirmCard, noun: ["inbjudan", "inbjudningar"], done: ["återkallad", "återkallade"], after: (gone) => { announceRemoved(gone); return refresh(); },
    question: marked.length === 1 ? { title: "Återkalla inbjudan?", message: "En skickad inbjudningslänk slutar fungera.", confirmLabel: "Återkalla inbjudan", tone: "danger" }
      : { title: `Återkalla ${marked.length} inbjudningar?`, message: "Skickade inbjudningslänkar slutar fungera.", list: names, confirmLabel: "Återkalla inbjudningarna", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => administer({ action: "invitation_revoke", invitationId: id })) });
  const notMembers = "Avmarkera inbjudningarna först. De återkallas med Återkalla inbjudan.";
  const notInvitations = "Avmarkera personerna först. Bara inbjudningar kan skickas och återkallas.";
  const marksHead = (cards: boolean) => listMarksHead({ marks: marking.marks, testId: "users", cards, actions: <>
    <MarkedButton icon={PauseCircle} reason={!marked.length ? markFirst("personer") : !allMembers ? notMembers : marked.every((item) => item.status === "active") ? null : "Bara aktiva medarbetare kan pausas. Avmarkera de andra först."}
      busy={waits} onClick={() => void pauseMarked()} testId="users-pause-marked">Pausa</MarkedButton>
    <MarkedButton icon={PlayCircle} reason={markOne(marked.length, "en person", "aktivera") ?? (marked[0]?.status === "paused" ? null : "Bara en pausad medarbetare kan aktiveras.")}
      busy={waits} onClick={() => { const [item] = marked; if (item) void reactivate({ user: { email: item.email, isActive: true } }).then((done) => { if (done) marking.marks.onChange([]); }); }} testId="users-activate-marked">Aktivera</MarkedButton>
    {data?.invitationDeliveryEnabled ? <MarkedButton icon={RotateCw} reason={!marked.length ? markFirst("inbjudningar") : allInvitations ? null : notInvitations}
      busy={waits} onClick={() => void sendMarked()} testId="users-send-marked">{allInvitations && marked.every((item) => item.status === "sent") ? "Skicka igen" : "Skicka"}</MarkedButton> : null}
    <MarkedButton danger reason={!marked.length ? markFirst("inbjudningar") : allInvitations ? null : notInvitations} busy={waits} onClick={() => void revokeMarked()} testId="users-revoke-marked">Återkalla inbjudan</MarkedButton>
    <MarkedButton danger reason={!marked.length ? markFirst("personer") : allMembers ? null : notMembers} busy={waits} onClick={() => void removeMarked()} testId="users-remove-marked">Ta bort</MarkedButton>
  </> });

  if (error)
    return (
      <div className="min-w-0">
        <PageHeader title="Användare" />
        <Panel title="Kunde inte hämta användarna">
          <p role="alert">{error}</p>
          <Button className="mt-4" onClick={() => void load()}>Försök igen</Button>
        </Panel>
      </div>
    );

  const form = data ? <DialogPage pageKey="anvandare" size="page" open={inviteOpen} onOpenChange={setInviteOpen}
    title={editingMember ? "Redigera användare" : editingInvitation ? "Redigera inbjudan" : "Bjud in"} description={editingMember ? "Roll, yrkesprofil och behörigheter." : "Namn, e-post, roll, yrkesprofil och vad personen får göra."}>
      <form
        className="space-y-4"
        id="member-form"
        onSubmit={async (e) => {
          e.preventDefault();
          // Stegbyte med besked (2026-12-06): asked before the invitation is sent; the confirmed move is made on the server.
          const check = editingMember ? { go: true, apply: null } : await seatCheck(member.email.trim());
          if (!check.go) return;
          if (
            await perform(
              {
                action: editingMember ? "member_save" : "invitation_create",
                organizationId: members?.id,
                ...member,
                ...(check.apply ? { tierChange: check.apply } : {}),
              },
              editingMember
                ? "Rollen är sparad."
                : data.invitationDeliveryEnabled
                  ? "Inbjudan är skickad."
                  : "Inbjudan är sparad. E-post skickas när inbjudningar är påslagna under Drift och säkerhet.",
            )
          ) {
            setEditingMember(false);
            setEditingInvitation(false);
            setMember(blankMember());
            setInviteOpen(false);
          }
        }}
      >
        <Field
          label="Namn"
          id="member-name"
          value={member.name}
          onChange={(v) => setMember((m) => ({ ...m, name: v }))}
          required
        />
        <Field
          label="E-post"
          id="member-email"
          type="email"
          value={member.email}
          onChange={(v) => setMember((m) => ({ ...m, email: v }))}
          disabled={editingMember}
          required
        />
        <div>
          <label
            htmlFor="member-role"
            className="mb-2 block text-xs font-medium"
          >
            Roll i företaget
          </label>
          <select
            id="member-role"
            className="form-select"
            value={member.role}
            onChange={(e) =>
              setMember((m) => ({ ...m, role: e.target.value }))
            }
          >
            <option value="MEMBER">Medarbetare – kundregister och kontroller</option>
            <option value="ADMIN">
              Företagsadmin – även företag och användare
            </option>
          </select>
        </div>
        {/* Yrkesprofil (2026-11-01): what is shown first; it never grants anything. The suggested rights stand in the box below. */}
        <div className="space-y-2" data-testid="member-work-profile-editor">
          <label htmlFor="member-work-profile" className="mb-2 block text-xs font-medium">Yrkesprofil</label>
          <WorkProfileTitleSearch onPick={(profile) => void chooseProfile(profile)} />
          <select id="member-work-profile" className="form-select" value={member.workProfile ?? ""} onChange={(e) => void chooseProfile((e.target.value || null) as WorkProfile | null)}>
            <WorkProfileOptions none="Ingen – personen kan välja själv" areas={normalizeWorkAreas(members?.profile?.workAreas)} />
          </select>
          <p className="text-xs leading-5 text-muted-foreground">{member.workProfile ? `${workProfileHint(member.workProfile)} ` : ""}Styr bara vad som visas först. Behörigheterna nedan avgör vad personen får göra.</p>
        </div>
        {/* Arbetsvy (2026-10-08): only what is shown first on the person's phone and tablet, never what they may do. Under Anpassa since 2026-11-01: the profile fills it in. */}
        <AdvancedFold title="Anpassa visning" summary="Arbetsvyn följer yrkesprofilen om du inte väljer en annan" testId="member-custom-view"
          open={Boolean(member.workView && member.workView !== (member.workProfile ? WORK_PROFILE[member.workProfile].workView : null))} openKey={inviteOpen ? member.email || "ny" : ""}>
        <div className="space-y-2" data-testid="member-work-view-editor">
          <label htmlFor="member-work-view" className="mb-2 block text-xs font-medium">Arbetsvy</label>
          <select id="member-work-view" className="form-select" value={member.workView ?? ""}
            onChange={(e) => setMember((m) => ({ ...m, workView: (e.target.value || null) as WorkView | null }))}>
            <option value="">Ingen – standardvisningen</option>
            {WORK_VIEWS.map((view) => <option key={view} value={view}>{WORK_VIEW_LABEL[view]}</option>)}
          </select>
          <p className="text-xs leading-5 text-muted-foreground">{member.workView ? WORK_VIEW_DESCRIPTION[member.workView] : "Appvyn på mobil och surfplatta, Allt på dator."} Arbetsvyn styr bara vad som visas först. Behörigheterna nedan avgör vad personen får göra. Byter du vy återställs personens egna visningsval.</p>
          {editingMember ? <CheckboxRow checked={member.workViewReset} onCheckedChange={(v) => setMember((m) => ({ ...m, workViewReset: v === true }))} label="Återställ personens egna visningsval" /> : null}
        </div>
        </AdvancedFold>
        {member.role === "MEMBER" ? <div className="rounded-xl border bg-muted/25 p-4">
          {/* Rättigheter (UX-granskningen C3, 2026-10-22): one of the four presets first; the whole matrix only under Anpassa
              rättigheter, open from the start when the person's rights match no preset. */}
          <div><p className="text-sm font-semibold">Behörigheter i Workflow</p><p className="mt-1 text-xs leading-5 text-muted-foreground">Välj vad personen får göra, till exempel Utföra arbete.</p></div>
          {member.workProfile ? <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3" data-testid="member-suggested-rights">
            <p className="min-w-0 text-xs leading-5"><span className="font-medium">Föreslaget för {WORK_PROFILE[member.workProfile].label}:</span> {WORK_PROFILE[member.workProfile].rights.join(", ")}</p>
            {sameGrants(member.workflowPermissions.grants, suggestedRights(member.workProfile).grants) ? <span className="text-xs text-muted-foreground">Används</span>
              : <Button type="button" size="sm" variant="outline" onClick={() => setMember((current) => ({ ...current, workflowPermissions: suggestedRights(current.workProfile!) }))} data-testid="member-use-suggested">Använd förslaget</Button>}
          </div> : null}
          <div className="mt-4 grid gap-2 sm:grid-cols-2" aria-label="Färdiga val">{workflowPermissionPresets.map((preset) => {
            const selected = (preset.id !== "none" || !rightsMissing) && preset.profile.grants.length === member.workflowPermissions.grants.length && preset.profile.grants.every((grant) => member.workflowPermissions.grants.includes(grant));
            return <button key={preset.id} type="button" aria-pressed={selected} className={`rounded-lg border p-3 text-left transition-colors ${selected ? "border-primary bg-primary/10" : "bg-card hover:bg-muted"}`} onClick={() => { setNoneChosen(preset.id === "none"); setMember((current) => ({ ...current, workflowPermissions: { version: 1, grants: [...preset.profile.grants] } })); }}><span className="block text-xs font-semibold">{preset.label}</span><span className="mt-1 block text-xs leading-4 text-muted-foreground">{preset.description}</span></button>;
          })}</div>
          <div className="mt-4"><AdvancedFold title="Anpassa behörigheter" summary="Välj behörighet för behörighet i varje område" testId="member-custom-rights"
            open={member.workflowPermissions.grants.length > 0 && !workflowPermissionPresets.some((preset) => preset.profile.grants.length === member.workflowPermissions.grants.length && preset.profile.grants.every((grant) => member.workflowPermissions.grants.includes(grant)))}
            openKey={inviteOpen ? member.email || "ny" : ""}>
          <div className="flex flex-wrap items-start justify-between gap-3"><p className="text-xs leading-4 text-muted-foreground">Det som behövs läggs till av sig självt. Den som får skapa, redigera eller rapportera får också läsa. Den som får färdigställa eller återöppna får också redigera.</p><Button type="button" size="sm" variant="outline" onClick={() => setMember((current) => ({ ...current, workflowPermissions: noWorkflowPermissionProfile() }))}>Rensa alla</Button></div>
          <div className="space-y-3">{(Object.entries(workflowPermissionMatrix).filter(([subject]) => subject !== "invoicing" || clientExtensions.CustomerInvoices) as [WorkflowPermissionSubject, readonly ("read" | "create" | "edit" | "complete" | "reopen" | "report" | "archive" | "publish")[]][]).map(([subject, actions]) => {
            return <fieldset key={subject} className="field-group rounded-lg border p-3"><legend className="px-1 text-xs font-semibold">{subjectLabel(subject)}</legend><div className="mt-1 flex flex-wrap gap-x-4 gap-y-2">{actions.map((action) => {
              const grant = `${subject}:${action}` as WorkflowPermissionGrant;
              const checked = member.workflowPermissions.grants.includes(grant);
              const label = actionLabel(subject, action);
              return <CheckboxRow key={action} textSize="xs" aria-label={`${subjectLabel(subject)}: ${label}`} checked={checked} onCheckedChange={(value) => setMember((current) => ({ ...current, workflowPermissions: applyWorkflowPermissionToggle(current.workflowPermissions, subject, action, value === true) }))} label={label} />;
            })}</div></fieldset>;
          })}</div>
          </AdvancedFold></div>
        </div> : <div className="notice">Företagsadmin har alla behörigheter. Behörigheterna per modul gäller rollen Medarbetare.</div>}
        <CheckboxRow checked={member.canDeleteControls} onCheckedChange={(v) =>
              setMember((m) => ({ ...m, canDeleteControls: v === true }))
            } label="Tillåt medarbetaren att radera kontroller" />
        {/* Inbjudningar (2026-11-20): Bjud in when e-mail is on; otherwise one sentence says where they are switched on. */}
        {!editingMember && !data.invitationDeliveryEnabled ? <p className="text-xs leading-5 text-muted-foreground" data-testid="invitation-delivery-off">Inbjudningar skickas inte med e-post än. Inbjudan sparas här, och mejlen slås på under Installation › Drift och säkerhet › Mejl till användarna.</p> : null}
        <DialogActions cancel={{ onClick: () => setInviteOpen(false) }} primary={{ label: editingMember ? "Spara" : data.invitationDeliveryEnabled ? "Bjud in" : "Spara inbjudan", type: "submit", icon: editingMember ? <Save /> : <MailPlus />, busy, disabledReason: rightsMissing ? "Välj vad personen får göra i Workflow." : null, testId: "member-save" }} />
      </form>
  </DialogPage> : null;

  // The person's or the invitation's own page. A name read in the list is there at once; a direct address shows the page's
  // shape until the company and the person are read, so nothing moves when they come.
  if (pageOpen) {
    const back = <PageBackButton href={USERS_HREF} testId="user-back" />;
    if (!data || !openRead || leaving) return <div className="min-w-0" data-testid="user-page">
      {confirmElement}
      <PageHeader title={openName || "Användare"} actions={back} />
      <DelayedSkeleton testId="user-page-loading"><div className="rounded-xl border bg-card px-3.5 py-3"><RowsSkeleton rows={5} label="Hämtar personen…" /></div></DelayedSkeleton>
    </div>;
    if (openMember) return <div className="min-w-0" data-testid="user-page">
      {confirmElement}
      <PageHeader title={openName} description={openMember.user.email} actions={<>{back}
        <Button type="button" onClick={() => editMembership(openMember)} data-testid="user-edit"><Pencil />Redigera</Button></>}>
        <div className="mt-2 flex flex-wrap gap-2"><StatusBadge status={memberStatus(openMember)} /></div>
      </PageHeader>
      <CardColumns testId="user-columns"
        left={<>
        <Panel className="min-w-0" icon={UserCog} title="Uppgifter och roll">
          <dl className="grid gap-3">
            <Fact label="Namn">{openMember.user.name || "—"}</Fact>
            <Fact label="E-post"><span className="[overflow-wrap:anywhere]">{openMember.user.email}</span></Fact>
            <Fact label="Roll" testId="user-role">{userRoleLabel(openMember.role)}</Fact>
          </dl>
        </Panel>
        <Panel className="min-w-0" icon={LayoutGrid} title="Yrkesprofil och arbetsvy">
          <WorkProfileFact permissions={openMember.workflowPermissions} />
          <WorkViewFact permissions={openMember.workflowPermissions} />
        </Panel>
        </>}
        right={<>
        <Panel className="min-w-0" icon={Clock} title="Inbjudan och status">
          <dl className="grid gap-3">
            <Fact label="Status" testId="user-status-text">{!openMember.user.isActive ? "Kontot är inaktivt" : !openMember.isActive ? "Pausad" : "Aktiv"}</Fact>
          </dl>
          {!openMember.isActive ? <Button type="button" variant="outline" className="mt-4" disabled={busy} data-testid="user-activate"
            onClick={() => void reactivate(openMember)}><PlayCircle />Aktivera</Button> : null}
        </Panel>
        <Panel className="min-w-0" icon={ShieldCheck} title="Behörigheter" actions={<Button type="button" size="sm" variant="ghost" onClick={() => editMembership(openMember)} data-testid="user-edit-rights"><Pencil />Anpassa</Button>}>
          <RightsSummary role={openMember.role} permissions={openMember.workflowPermissions} canDeleteControls={openMember.canDeleteControls} />
        </Panel>
        </>} />
      <DangerZone className="mt-4" testId="user-danger-zone" description="En pausad medarbetare kan du aktivera igen. Att ta bort någon går inte att ångra.">
        {openMember.isActive ? <Button type="button" variant="outline" disabled={busy} data-testid="user-pause"
          onClick={() => void perform({ action: "member_status", organizationId: members!.id, email: openMember.user.email, isActive: false }, "Medarbetaren är pausad.")}><PauseCircle />Pausa</Button> : null}
        <Button type="button" variant="outline" className="text-destructive" disabled={busy} data-testid="user-remove" onClick={() => void (async () => {
          if (await confirmCard({ title: "Ta bort medarbetaren?", message: "Personen förlorar åtkomsten till företaget. Kontroller och kunder behålls i företaget. Personens kompetenskort sparas i tre månader och raderas sedan. Du kan ta bort det tidigare under Egenkontroll.", confirmLabel: "Ta bort medlem", tone: "danger" }))
            await performAndLeave({ action: "member_remove", organizationId: members!.id, email: openMember.user.email }, "Medarbetaren är borttagen.");
        })()}><Trash2 />Ta bort medarbetare</Button>
        <Button type="button" variant="outline" className="text-destructive" disabled={busy} data-testid="user-erase" onClick={() => void erasePerson(openMember)}><UserX />Radera personuppgifter</Button>
      </DangerZone>
      {form}
    </div>;
    if (openInvitation) return <div className="min-w-0" data-testid="user-page">
      {confirmElement}
      <PageHeader title={openName} description={openInvitation.email} actions={<>{back}
        <Button type="button" disabled={busy} onClick={() => editInvitation(openInvitation)} data-testid="user-edit"><Pencil />Redigera</Button></>}>
        <div className="mt-2 flex flex-wrap gap-2"><StatusBadge status={invitationStatus(openInvitation)} /></div>
      </PageHeader>
      <CardColumns testId="user-columns"
        left={<>
        <Panel className="min-w-0" icon={UserCog} title="Uppgifter och roll">
          <dl className="grid gap-3">
            <Fact label="Namn">{openInvitation.name || "—"}</Fact>
            <Fact label="E-post"><span className="[overflow-wrap:anywhere]">{openInvitation.email}</span></Fact>
            <Fact label="Roll" testId="user-role">{userRoleLabel(openInvitation.role)}</Fact>
          </dl>
        </Panel>
        <Panel className="min-w-0" icon={LayoutGrid} title="Yrkesprofil och arbetsvy">
          <WorkProfileFact permissions={openInvitation.workflowPermissions} />
          <WorkViewFact permissions={openInvitation.workflowPermissions} />
        </Panel>
        </>}
        right={<>
        <Panel className="min-w-0" icon={Mail} title="Inbjudan och status">
          <dl className="grid gap-3">
            <Fact label="Status" testId="user-status-text">{openInvitation.status === "PENDING" ? `Skickad · giltig till ${formatSwedish(openInvitation.expiresAt!, { dateStyle: "short", timeStyle: "short" })}` : "Sparad · skickas när inbjudningar via e-post är påslagna"}</Fact>
          </dl>
          {data.invitationDeliveryEnabled ? <Button type="button" variant="outline" className="mt-4" disabled={busy} data-testid="invitation-send"
            onClick={() => void perform({ action: "invitation_send", organizationId: members!.id, invitationId: openInvitation.id }, openInvitation.status === "PENDING" ? "En ny inbjudningslänk har skickats." : "Inbjudan har skickats.")}><RotateCw />{openInvitation.status === "PENDING" ? "Skicka igen" : "Skicka"}</Button> : null}
        </Panel>
        <Panel className="min-w-0" icon={ShieldCheck} title="Behörigheter" actions={<Button type="button" size="sm" variant="ghost" onClick={() => editInvitation(openInvitation)} data-testid="user-edit-rights"><Pencil />Anpassa</Button>}>
          <RightsSummary role={openInvitation.role} permissions={openInvitation.workflowPermissions} canDeleteControls={openInvitation.canDeleteControls} />
        </Panel>
        </>} />
      <DangerZone className="mt-4" testId="user-danger-zone" description="Länken i inbjudan som redan har skickats slutar fungera.">
        <Button type="button" variant="outline" className="text-destructive" disabled={busy} data-testid="invitation-revoke" onClick={() => void (async () => {
          if (await confirmCard({ title: "Återkalla inbjudan?", message: "En skickad inbjudningslänk slutar fungera.", confirmLabel: "Återkalla inbjudan", tone: "danger" }))
            await performAndLeave({ action: "invitation_revoke", organizationId: members!.id, invitationId: openInvitation.id }, "Inbjudan är återkallad.");
        })()}><Trash2 />Återkalla inbjudan</Button>
      </DangerZone>
      {form}
    </div>;
    return <div className="min-w-0" data-testid="user-page">
      <PageHeader title="Användare" actions={back} />
      <Empty title="Personen finns inte här" description="Personen kan ha tagits bort, eller hör till ett annat företag." />
    </div>;
  }

  // The list. The toolbar and the frame stand from the start; only the rows and the counts come when the page is read.
  const counts = list.data?.counts ?? null;
  const visible = list.items ?? [];
  const rowsRead = Boolean(data && list.items);
  const empty = filter === "all" && !query.trim();
  // Lista med förhandsvisning (2026-12-15): the shared frame; the pane reads the person or the invitation as their own page does.
  const pane = (open: ListSplitPane) => <UserPreview open={open} known={visible.find((item) => item.href === open.href) ?? null} />;
  // The preview belongs to the list of people (2026-12-16): beside Grupper, Säkerhet or Administrationshistorik there is nothing to
  // preview, so neither the pane nor the Förhandsvisning button stands there (openPart, read at the top).
  return (<ListSplit list="users" listAway={openPart !== null && openPart !== "users"} personId={personId} pane={pane}>
    <div className="min-w-0 space-y-6" data-testid="users-page">
      {confirmElement}
      <div>
        <PageHeader title="Användare" description={`Medarbetare, inbjudningar och behörigheter${members ? ` i ${members.name}` : ""}.`}
          actions={<>{mayInvite && !(native && !local) ? <Button type="button" disabled={!data} disabledReason={local ? "Kollegor kräver Cloud." : null} onClick={startInvite} data-testid="invite-open"><UserPlus />Bjud in</Button> : null}</>} />
        {/* The list is the first part of Användare in the settings list (beslut 2026-12-11); the heading and Bjud in stand over every part. */}
        <SettingsPart id="users" wide>
        <ListFilterBar testId="users"
          chips={{ label: "Visa", chips: USER_FILTERS.map((value) => ({ value, label: USER_FILTER_LABEL[value], count: counts?.[value] ?? null })), value: filter, onChange: setFilter, testId: "users-filter" }}
          search={{ label: "Sök användare", placeholder: "Sök namn, e-post eller roll", value: query, onChange: setQuery, testId: "users-search" }}
          sort={{ value: prefs.sort, options: USER_SORT_OPTIONS, onChange: prefs.setSort }}
          view={{ value: prefs.view, onChange: prefs.setView }} />
        <div className="mt-4" data-testid="users-list" data-view={prefs.view}>
          {data && !members ? <Empty title="Inget företag att administrera" description="Användare hanteras av företagets administratör." />
            : list.error && !list.items?.length ? <p role="alert" className="notice text-destructive">{list.error}</p>
            : !rowsRead ? <DelayedSkeleton testId="users-loading"><div className="rounded-xl border bg-card px-3.5 py-3"><RowsSkeleton rows={7} label="Hämtar användare…" /></div></DelayedSkeleton>
            : !visible.length ? (empty ? <Empty title="Inga användare" description="Bjud in den första medarbetaren." /> : <div className="notice">Inget matchar urvalet. Ändra filter eller sökning.</div>)
            : prefs.view === "cards" ? <ListCardGrid marks={marksHead(true)}>{visible.map((item) => <ListCard key={`${item.kind}-${item.id}`} testId="users-row" href={item.href} icon={<UserIcon kind={item.kind} />}
              mark={<MarkBox card marks={marking.marks} id={item.id} name={item.name} />}
              title={item.name} subtitle={item.email !== item.name ? item.email : undefined} badges={<StatusBadge status={item.status} />}
              facts={[{ icon: ShieldCheck, label: "Roll", value: userRoleLabel(item.role) }]} />)}</ListCardGrid>
            : <ListTable label={`Användare, ${list.total ?? visible.length}`} fluid grid={USERS_GRID} columns={[{ label: "Användare" }, { label: "Roll" }, { label: "Status" }, LIST_OPEN_COLUMN]} marks={marksHead(false)}>
              {visible.map((item) => <MarkRow key={`${item.kind}-${item.id}`} marks={marking.marks} id={item.id} name={item.name}><ListTableLink grid={USERS_GRID} className="tap-card grid-cols-[minmax(0,1fr)_auto_1rem]" href={item.href} data-testid="users-row">
                <span role="cell" className="flex min-w-0 items-center gap-3"><UserIcon kind={item.kind} />
                  <span className="min-w-0"><span className="block truncate font-medium">{item.name}</span>
                    {item.email !== item.name ? <span className="block truncate text-xs text-muted-foreground" title={item.email}>{item.email}</span> : null}
                    <span className="block truncate text-xs text-muted-foreground @2xl:hidden">{userRoleLabel(item.role)}</span></span></span>
                <span role="cell" className="hidden min-w-0 truncate text-muted-foreground @2xl:block">{userRoleLabel(item.role)}</span>
                <span role="cell"><StatusBadge status={item.status} /></span>
                <span role="cell" className="flex justify-end"><RowChevron /></span>
              </ListTableLink></MarkRow>)}
            </ListTable>}
          {rowsRead ? <ShowMore shown={visible.length} total={list.total} hasMore={list.hasMore} busy={list.busy} onMore={() => void list.more()} testId="users-more" /> : null}
        </div>
        </SettingsPart>
        {form}
      </div>
      {/* The other parts have no preview of their own: their lists show no Förhandsvisning, also where every part stands on the page. */}
      <ListPreviewProvider value={null}>
      {/* Grupper (2026-12-04): who gets a job – Snickare, Elektriker – with an optional Gruppansvarig; Cloud only. */}
      {members && !local ? <SettingsPart id="groups" wide><WorkGroupsPanel people={people ?? []} /></SettingsPart> : null}
      {children}
      {/* Administrationshistorik (one page per tab, 2026-10-15): folded at the end, open when the address asks for it. */}
      {log && data ? <SettingsPart id="log" wide>
        <ActivityLogPanel icon={History} title="Administrationshistorik" description="Vem som ändrade användare, roller och inställningar, senaste först." foldKey="administration-history" startOpen openWhen={log === "open"}
          source="/api/administration?part=log" testId="administration-log" searchLabel="Sök i administrationshistoriken" empty="Ändringar av företag och medarbetare visas här." revision={revision} />
      </SettingsPart> : null}
      </ListPreviewProvider>
    </div>
  </ListSplit>);
}

/**
 * Förhandsvisningen bredvid Användare (2026-12-15): what the row does not say – the work profile, the work view and what the person
 * may do; for an invitation also when it was sent and how long it holds. Read from the same address as the person's own page.
 */
function UserPreview({ open, known }: { open: ListSplitPane; known: UserListItem | null }) {
  const params = new URL(open.href, "http://local").searchParams;
  const person = params.get("person");
  const { data, error } = usePreview<{ member?: Member; invitation?: Invitation }>(`/api/administration?${new URLSearchParams({ part: person ? "person" : "invitation", id: person ?? params.get("invitation") ?? "" })}`);
  const shown = data?.member ?? data?.invitation ?? null;
  const invitation = data?.invitation ?? null;
  const title = data?.member ? data.member.user.name || data.member.user.email : invitation ? invitation.name || invitation.email : known?.name || "Användare";
  return <ListPreviewPane kind={person ? "Användare" : "Inbjudan"} title={title} {...open} error={error} loading={data ? undefined : "Hämtar personen…"} testId="user-pane"
    badges={known ? <StatusBadge status={known.status} /> : undefined}
    facts={shown ? [
      { label: "Yrkesprofil", value: (() => { const chosen = readWorkProfile(shown.workflowPermissions)?.profile; return chosen ? WORK_PROFILE[chosen].label : "Ingen vald"; })() },
      { label: "Arbetsvy", value: (() => { const chosen = readWorkView(shown.workflowPermissions)?.view; return chosen ? WORK_VIEW_LABEL[chosen] : "Standardvisningen"; })() },
      invitation?.sentAt ? { label: "Skickad", value: formatSwedish(invitation.sentAt, { dateStyle: "medium" }) } : null,
      invitation?.status === "PENDING" && invitation.expiresAt ? { label: "Giltig till", value: formatSwedish(invitation.expiresAt, { dateStyle: "medium", timeStyle: "short" }) } : null,
    ] : undefined}>
    {shown ? <section aria-label="Behörigheter" className="rounded-lg border bg-card p-3" data-testid="user-pane-rights">
      <h3 className="mb-2 text-xs font-semibold text-muted-foreground">Behörigheter</h3>
      <RightsSummary role={shown.role} permissions={shown.workflowPermissions} canDeleteControls={shown.canDeleteControls} />
    </section> : null}
  </ListPreviewPane>;
}

function WorkProfileFact({ permissions }: { permissions: unknown }) {
  const chosen = readWorkProfile(permissions)?.profile;
  return <p className="mb-3 text-sm font-medium" data-testid="member-work-profile">{chosen ? WORK_PROFILE[chosen].label : "Ingen yrkesprofil vald"}</p>;
}

function WorkViewFact({ permissions }: { permissions: unknown }) {
  const chosen = readWorkView(permissions)?.view;
  return <>
    <p className="text-sm font-medium" data-testid="member-work-view">{chosen ? WORK_VIEW_LABEL[chosen] : "Ingen vald"}</p>
    <p className="mt-1 text-xs leading-5 text-muted-foreground">{chosen ? WORK_VIEW_DESCRIPTION[chosen] : "Appvyn på mobil och surfplatta, Allt på dator."} Styr bara vad som visas först.</p>
  </>;
}

/** What the person may do, read from the same matrix as Anpassa rättigheter. */
function RightsSummary({ role, permissions, canDeleteControls }: { role: string; permissions: unknown; canDeleteControls: boolean }) {
  const deleting = <p className="mt-3 text-xs text-muted-foreground" data-testid="user-can-delete">{canDeleteControls ? "Får radera kontroller." : "Får inte radera kontroller."}</p>;
  if (role !== "MEMBER") return <><p className="text-sm">Företagsadmin har alla behörigheter.</p>{deleting}</>;
  const grants = normalizeWorkflowPermissionProfile(permissions).grants;
  const preset = workflowPermissionPresets.find((item) => sameGrants(item.profile.grants, grants));
  const lines = (Object.entries(workflowPermissionMatrix) as [WorkflowPermissionSubject, readonly string[]][]).flatMap(([subject, actions]) => {
    const held = actions.filter((action) => (grants as readonly string[]).includes(`${subject}:${action}`));
    return held.length ? [{ subject, text: held.map((action) => actionLabel(subject, action)).join(", ") }] : [];
  });
  return <>
    <p className="text-sm font-medium" data-testid="user-rights-preset">{preset?.label ?? (grants.length ? "Anpassade behörigheter" : "Ingen åtkomst")}</p>
    {lines.length ? <dl className="mt-3 grid gap-2" data-testid="user-rights">{lines.map((line) => <Fact key={line.subject} label={subjectLabel(line.subject)}>{line.text}</Fact>)}</dl> : null}
    {deleting}
  </>;
}
