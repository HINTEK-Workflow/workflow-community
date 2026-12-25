"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useNativeTopBar } from "@/components/native/top-bar";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, Cog, ExternalLink, HardHat, Hourglass, KeyRound, Link2, LogIn, Pencil, PlayCircle, Plus, Printer, QrCode, RefreshCw, ShieldBan, Trash2, UserRound, Users, Wrench, X } from "lucide-react";
import { AreaIcon } from "@/components/area-icon";
import { useEntryState } from "@/components/history-nav";
import { RowChevron } from "@/components/row-chevron";
import { CardColumns, FullWidthCard } from "@/components/card-columns";
import { ListPreviewPane, PreviewRows } from "@/components/list-preview-pane";
import { ListSplit, type ListSplitPane } from "@/components/list-split";
import { LIST_OPEN_COLUMN, ListCard, ListCardGrid, ListFilterBar, ListTable, ListTableLink, useListPrefs } from "@/components/list-filter-bar";
import { listMarksHead, MarkBox, MarkedButton, markFirst } from "@/components/list-marks";
import { PageBackButton, PageHeader, usePageTrail } from "@/components/page-shell";
import { DelayedSkeleton, RowsSkeleton } from "@/components/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { CopyButton } from "@/components/ui/copy-button";
import { LabelPrinter } from "@/features/labels/label-printing";
import { qrSvgDataUrl } from "@/features/labels/raster";
import type { LabelItem } from "@/lib/labels/layout";
import { CheckField, DangerZone, DialogActions, Empty, Field, Modal, Panel, SwitchRow, ShowMore } from "@/features/kfid/ui";
import { ChoiceCard } from "@/components/ui/choice-card";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";
import { useConfirm, type ConfirmOptions } from "@/features/kfid/confirm";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { api } from "@/features/kfid/api";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { useLoadEffect } from "@/lib/use-load-effect";
import { formatSwedish } from "@/lib/swedish-time";
import { OPERATOR_ADMIN_HREF, operatorAccountHref } from "@/lib/operator/admin-notice";
import { INACTIVITY_MAX, INACTIVITY_MIN, INTAKE_LABELS, INTAKES, OPERATOR_PASSWORD_MIN, OPERATOR_PASSWORD_RULES, operatorPasswordProblem, type Intake } from "@/lib/operator/rules";
import type { operatorAdminView } from "@/lib/operator/accounts-server";

/**
 * Operatörskonton (2026-10-30; as Kunder 2026-10-31; a button on the page Användare since 2026-11-02), Cloud, the
 * company's admin. The page is cards: Operatörssidans adress, Konton (the shared filter bar; a row opens the account's own
 * page, `&account=<id>`), the approval list, Felanmälan (causes, where a report goes, the inactivity time, the prepared AI
 * switch), Maskiner som syns (the machines' links and QR codes), Inloggning med Microsoft (folded, optional) and
 * Lösenordsregler. The server checks admin, company, Cloud and Origin on every call.
 */
type View = Awaited<ReturnType<typeof operatorAdminView>>;
type Account = View["accounts"][number];
type Draft = { id: string | null; username: string; password: string; active: boolean; nodeIds: string[] };
type AccountFilter = "all" | "active" | "blocked";
type AccountSort = "name" | "login";
const URL_PATH = "/api/operator-accounts";
/** Operatörskonto, Status and the arrow, from the table's own 42 rem. */
const ACCOUNT_GRID = "@2xl:grid-cols-[minmax(0,1fr)_8rem_1rem]";
const ACCOUNT_FILTERS: readonly AccountFilter[] = ["all", "active", "blocked"];
const ACCOUNT_FILTER_LABEL: Record<AccountFilter, string> = { all: "Alla", active: "Aktiva", blocked: "Spärrade" };
const ACCOUNT_SORTS = ["name", "login"] as const;
const ACCOUNT_SORT_OPTIONS: readonly { value: AccountSort; label: string }[] = [{ value: "name", label: "Namn" }, { value: "login", label: "Senast inloggad" }];

const MS_RESULT: Record<string, string> = {
  connected: "Katalogen är kopplad. Be katalogens administratör ge medgivandet.",
  consented: "Medgivandet är sparat. Välj grupp och kontrollera.",
  expired: "Kopplingen tog för lång tid. Försök igen.",
  token: "Microsoft-inloggningen kunde inte kontrolleras. Försök igen.",
  tenant: "Installationens Microsoft-inställning godtar inte katalogen.",
  locked: "Företaget har låst Microsoft-inloggning till en annan katalog.",
  "no-consent": "Medgivandet gavs inte.",
  off: "Microsoft-inloggning är inte påslagen för installationen. Kontakta installationens administratör.",
};

const kindLabel = (account: Account) => account.kind === "microsoft" ? "Microsoft" : account.shared ? "Terminal" : "E-post";
const StatusBadge = ({ active }: { active: boolean }) => <Badge variant="outline" className={indicatorBadge(active ? "success" : "neutral")} data-testid="operator-account-status">{active ? "Aktiv" : "Spärrad"}</Badge>;
const NEEDS_MACHINES = "Nytt konto via Microsoft. Välj maskiner.";

export function OperatorAccountsAdmin({ notify, personId, msResult = "" }: { notify: (message: string, error?: boolean) => void; personId: string; msResult?: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const accountParam = params.get("account");
  const [data, setData] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirm, confirmElement] = useConfirm();
  const load = useCallback(async () => {
    try { setData(await api<View>(URL_PATH, { cache: "no-store" })); } catch (error) { notify((error as Error).message, true); }
  }, [notify]);
  useLoadEffect(load);
  const post = async (input: Record<string, unknown>, done: string) => {
    setBusy(true);
    try { const answer = await api<{ workOrder?: string; message?: string; ok?: boolean }>(URL_PATH, { method: "POST", body: JSON.stringify(input) }); notify(answer.message ?? (answer.workOrder ? `${done} Arbetsorder ${answer.workOrder}.` : done), answer.ok === false); await load(); return true; }
    catch (error) { notify((error as Error).message, true); return false; }
    finally { setBusy(false); }
  };

  const tree = useMemo(() => data?.tree ?? [], [data]);
  const editing = draft ? data?.accounts.find((item) => item.id === draft.id) ?? null : null;
  const openAccount = accountParam ? data?.accounts.find((item) => item.id === accountParam) ?? null : null;
  usePageTrail(openAccount ? { heading: openAccount.name } : {});
  const passwordProblem = draft && (draft.id === null || draft.password) ? operatorPasswordProblem(draft.password, { username: editing?.username ?? draft.username }) : "";
  const save = async () => {
    if (!draft) return;
    const ok = draft.id === null
      ? await post({ action: "create", username: draft.username, password: draft.password, active: draft.active, nodeIds: draft.nodeIds }, `Operatörskontot ${draft.username.trim()} är skapat.`)
      : await post({ action: "update", id: draft.id, active: draft.active, nodeIds: draft.nodeIds }, "Operatörskontot är sparat.")
        && (!draft.password || await post({ action: "password", id: draft.id, password: draft.password }, "Lösenordet är bytt. Kontot loggas ut på alla enheter."));
    if (ok) setDraft(null);
  };
  const toggleNode = (id: string) => setDraft((current) => current ? { ...current, nodeIds: current.nodeIds.includes(id) ? current.nodeIds.filter((item) => item !== id) : [...current.nodeIds, id] } : current);
  const depth = useMemo(() => new Map(tree.map((node) => [node.id, node.path.split(" › ").length - 1])), [tree]);
  const startEdit = (account: Account) => setDraft({ id: account.id, username: account.username, password: "", active: account.active, nodeIds: account.nodeIds });

  const modal = <Modal open={Boolean(draft)} onOpenChange={(value) => { if (!value) setDraft(null); }} title={draft?.id ? `Redigera ${editing?.name ?? "operatörskonto"}` : "Nytt operatörskonto"} size="form">
    {draft ? <div className="grid gap-4" data-testid="operator-account-form">
      {draft.id === null ? <Field id="op-new-name" label="Användarnamn" value={draft.username} onChange={(username) => setDraft({ ...draft, username })} info="E-post, eller ett namn som Press 4, Linje 2 eller Avdelning Montering." /> : null}
      {editing?.kind === "microsoft" ? null : <Field id="op-new-password" label={draft.id ? "Nytt lösenord (frivilligt)" : "Lösenord"} type="password" value={draft.password} onChange={(password) => setDraft({ ...draft, password })}
        help={draft.password ? passwordProblem || "Lösenordet duger." : `Minst ${OPERATOR_PASSWORD_MIN} tecken, inte ett vanligt lösenord.`} />}
      <fieldset className="grid gap-1" data-testid="operator-account-machines">
        <legend className="mb-1 text-xs font-medium">Ser maskiner</legend>
        {tree.length ? <ul className="max-h-64 overflow-y-auto rounded-md border p-2 text-sm">{tree.map((node) => <li key={node.id} style={{ paddingLeft: `${(depth.get(node.id) ?? 0) * 1.25}rem` }}>
          <CheckField id={`op-node-${node.id}`} label={node.name} description={node.objectType || undefined} checked={draft.nodeIds.includes(node.id)} onChange={() => toggleNode(node.id)} />
        </li>)}</ul> : <p className="text-sm text-muted-foreground">Det finns inga maskiner i Underhåll än.</p>}
        <p className="text-xs text-muted-foreground">En vald maskin tar med allt under den. Väljer du inget ser kontot inga maskiner.</p>
      </fieldset>
      <CheckField id="op-new-active" label="Aktivt" info="Ett spärrat konto kan inte logga in." checked={draft.active} onChange={(active) => setDraft({ ...draft, active })} />
      <DialogActions cancel={{ onClick: () => setDraft(null) }} primary={{ label: draft.id ? "Spara" : "Skapa", onClick: () => void save(), busy,
        disabledReason: draft.id === null && !draft.username.trim() ? "Skriv ett användarnamn." : passwordProblem || null, testId: "operator-account-save" }} />
    </div> : null}
  </Modal>;

  const native = useNativeMode();
  const startNew = () => setDraft({ id: null, username: "", password: "", active: true, nodeIds: [] });
  useNativeTopBar(native && !accountParam ? { title: "Operatörskonton", add: data && !busy ? { label: "Nytt operatörskonto", onClick: startNew, testId: "operator-account-new" } : null } : null);

  // The account's own page.
  if (accountParam) {
    const back = <PageBackButton href={OPERATOR_ADMIN_HREF} testId="operator-account-back" />;
    if (!data || leaving) return <div className="min-w-0" data-testid="operator-account-page">
      {confirmElement}
      <PageHeader title={openAccount?.name ?? "Operatörskonto"} actions={back} />
      <DelayedSkeleton testId="operator-account-loading"><div className="rounded-xl border bg-card px-3.5 py-3"><RowsSkeleton rows={5} label="Hämtar kontot…" /></div></DelayedSkeleton>
    </div>;
    if (!openAccount) return <div className="min-w-0" data-testid="operator-account-page">
      <PageHeader title="Operatörskonto" actions={back} />
      <Empty title="Kontot finns inte" description="Det kan ha tagits bort." />
    </div>;
    const machines = tree.filter((node) => openAccount.nodeIds.includes(node.id));
    return <div className="min-w-0" data-testid="operator-account-page">
      {confirmElement}
      {modal}
      <PageHeader title={openAccount.name} description={kindLabel(openAccount)} actions={<>{back}
        <Button type="button" disabled={busy} onClick={() => startEdit(openAccount)} data-testid="operator-account-edit"><Pencil />Redigera</Button></>}>
        <div className="mt-2 flex flex-wrap gap-2"><StatusBadge active={openAccount.active} /></div>
      </PageHeader>
      <CardColumns gap="gap-4">
        <Panel className="min-w-0" icon={UserRound} title="Uppgifter">
          <dl className="grid gap-3" data-testid="operator-account-facts">
            <Fact label="Användarnamn">{openAccount.username}</Fact>
            <Fact label="Inloggning">{openAccount.kind === "microsoft" ? "Microsoft" : "Lösenord"}{openAccount.shared ? " · delat konto, frågar efter ”Ditt namn” vid varje anmälan" : ""}</Fact>
            <Fact label="Senast inloggad">{openAccount.lastLoginAt ? formatSwedish(openAccount.lastLoginAt) : "Aldrig"}</Fact>
          </dl>
          {!openAccount.active ? <Button type="button" variant="outline" className="mt-4" disabled={busy} data-testid="operator-account-activate"
            onClick={() => void post({ action: "update", id: openAccount.id, active: true }, `${openAccount.name} är aktivt.`)}><PlayCircle />Aktivera</Button> : null}
        </Panel>
        <Panel className="min-w-0" icon={Cog} title="Ser maskiner" actions={<Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => startEdit(openAccount)}><Pencil />Välj</Button>}>
          {openAccount.needsMachines ? <p className="mb-2 text-xs font-medium text-amber-700 dark:text-amber-400">{NEEDS_MACHINES}</p> : null}
          {machines.length ? <ul className="space-y-1 text-sm" data-testid="operator-account-scope">{machines.map((node) => <li key={node.id} className="break-words">{node.path}</li>)}</ul>
            : <p className="text-sm text-muted-foreground" data-testid="operator-account-scope">Inga maskiner. Kontot kan inte felanmäla något.</p>}
        </Panel>
      </CardColumns>
      <DangerZone className="mt-4" testId="operator-account-danger-zone" description="Ett spärrat konto loggas ut och kan aktiveras igen. Felanmälningarna finns kvar om kontot tas bort.">
        {openAccount.active ? <Button type="button" variant="outline" disabled={busy} data-testid="operator-account-block"
          onClick={() => void post({ action: "update", id: openAccount.id, active: false }, `${openAccount.name} är spärrat och utloggat.`)}><ShieldBan />Spärra</Button> : null}
        <Button type="button" variant="outline" className="text-destructive" disabled={busy} data-testid="operator-account-remove" onClick={async () => {
          if (!(await confirm({ title: `Ta bort ${openAccount.name}?`, message: "Kontot loggas ut och kan inte logga in igen. Dess felanmälningar finns kvar.", confirmLabel: "Ta bort", tone: "danger" }))) return;
          setLeaving(true);
          if (await post({ action: "remove", id: openAccount.id }, `${openAccount.name} är borttaget.`)) router.replace(OPERATOR_ADMIN_HREF);
          setLeaving(false);
        }}><Trash2 />Ta bort</Button>
      </DangerZone>
    </div>;
  }

  const newAccount = native ? undefined : <Button type="button" disabled={busy || !data} onClick={startNew} data-testid="operator-account-new"><Plus />Nytt operatörskonto</Button>;
  // Lista med förhandsvisning (2026-12-15): the shared frame; the pane draws the account from the page's own answer.
  const pane = (open: ListSplitPane) => <OperatorAccountPreview open={open} account={data?.accounts.find((item) => operatorAccountHref(item.id) === open.href) ?? null} tree={tree} />;
  return <ListSplit list="operator_accounts" personId={personId} pane={pane}><div className="min-w-0" data-testid="operator-accounts-page">
    <PageHeader title="Operatörskonton" description="Operatörskonton kan bara göra felanmälningar på maskiner, från operatörssidan." actions={newAccount} />
    {confirmElement}
    {modal}
    {msResult && MS_RESULT[msResult] ? <p className="mb-4 rounded-md border px-3 py-2 text-sm" role="status" data-testid="operator-ms-result">{MS_RESULT[msResult]}</p> : null}
    {!data ? <DelayedSkeleton testId="operator-accounts-loading"><div className="rounded-xl border bg-card px-3.5 py-3"><RowsSkeleton rows={7} label="Hämtar operatörskonton…" /></div></DelayedSkeleton>
      : <div data-testid="operator-accounts-admin"><CardColumns gap="gap-4">
        <FullWidthCard><Panel className="min-w-0" icon={Link2} title="Operatörssidans adress" info="Dela adressen med operatörerna, eller sätt en QR-kod på maskinen. QR-koden för varje maskin hittar du under Maskiner som syns.">
          <p className="break-all rounded-md border bg-muted/40 px-3 py-2 font-mono text-xs" data-testid="operator-page-url">{data.pageUrl}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <CopyButton value={data.pageUrl} size="sm" onCopied={() => notify("Adressen är kopierad.")} />
            <Button asChild variant="outline" size="sm"><a href={data.pageUrl} target="_blank" rel="noopener noreferrer"><ExternalLink />Öppna</a></Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} data-testid="operator-new-address" onClick={async () => {
              if (!(await confirm({ title: "Ge sidan en ny adress?", message: "Den gamla adressen och dess QR-koder slutar gälla direkt.", confirmLabel: "Ny adress", tone: "danger" }))) return;
              await post({ action: "new_address" }, "Operatörssidan har en ny adress.");
            }}><RefreshCw />Ny adress</Button>
          </div>
        </Panel></FullWidthCard>

        <FullWidthCard><AccountsCard accounts={data.accounts} personId={personId} /></FullWidthCard>

        {data.pending.length ? <FullWidthCard><Panel className="min-w-0" icon={Hourglass} title="Väntar på godkännande" collapsible foldKey="operator-pending" description={`${data.pending.length} ${data.pending.length === 1 ? "felanmälan" : "felanmälningar"}`}>
          <PendingReports reports={data.pending} busy={busy} confirm={confirm} post={post} reload={load} />
        </Panel></FullWidthCard> : null}

        <Reports data={data} busy={busy} post={post} />
        {/* The narrow cards stacked beside Felanmälan (2026-11-01), so no empty room stands under them. */}
        <div className="grid min-w-0 items-start gap-4" data-testid="operator-side-cards">
          <Machines data={data} notify={notify} />
          <Panel className="min-w-0" icon={KeyRound} title="Lösenordsregler">
            <ul className="list-disc space-y-1 pl-5 text-sm" data-testid="operator-rules">{OPERATOR_PASSWORD_RULES.map((rule) => <li key={rule}>{rule}</li>)}</ul>
          </Panel>
          <MicrosoftGroup key={msResult} data={data} busy={busy} post={post} open={Boolean(msResult)} />
        </div>
      </CardColumns></div>}
  </div></ListSplit>;
}

/** Väntar på godkännande: a box on each report and Godkänn and Avvisa once, over the list (2026-12-21). One goes as before, with the work order's number in the answer; several one at a time through the same call. */
function PendingReports({ reports, busy, confirm, post, reload }: { reports: View["pending"]; busy: boolean; confirm: (next: ConfirmOptions) => Promise<boolean>; post: (input: Record<string, unknown>, done: string) => Promise<boolean>; reload: () => Promise<void> }) {
  const nameOf = (report: View["pending"][number]) => `${report.cause} · ${report.machine}`;
  const list = useListMarks({ items: reports, idOf: (report) => report.id, nameOf });
  const { marks, marked } = list;
  const waiting = busy || list.busy;
  const nothing = marked.length ? null : markFirst("felanmälningar");
  const decide = (action: "approve" | "reject") => marked.length === 1
    ? post({ action, reportId: marked[0]!.id }, action === "approve" ? "Felanmälan är godkänd." : "Felanmälan är avvisad.")
    : list.run({ confirm, noun: ["felanmälan", "felanmälningar"], done: action === "approve" ? ["godkänd", "godkända"] : ["avvisad", "avvisade"], after: reload,
      question: { title: `${action === "approve" ? "Godkänn" : "Avvisa"} ${marked.length} felanmälningar?`, message: action === "approve" ? "Varje felanmälan blir en egen arbetsorder." : "Det blir inga arbetsordrar av dem. Det går inte att ångra.", list: markedNames(marked.map(nameOf)), confirmLabel: action === "approve" ? "Godkänn" : "Avvisa", tone: action === "approve" ? "default" : "danger" },
      work: (ids) => removeEach(ids, (reportId) => api(URL_PATH, { method: "POST", body: JSON.stringify({ action, reportId }) })) });
  return <div className="overflow-hidden rounded-lg border text-sm">
    {listMarksHead({ marks, testId: "operator-pending", actions: <>
      <MarkedButton icon={Check} reason={nothing} busy={waiting} onClick={() => void decide("approve")} testId="operator-pending-approve-marked">Godkänn</MarkedButton>
      <MarkedButton icon={X} reason={nothing} busy={waiting} onClick={() => void decide("reject")} testId="operator-pending-reject-marked">Avvisa</MarkedButton>
    </> })}
    <ul className="divide-y" data-testid="operator-pending">{reports.map((report) => <li key={report.id} className="flex items-start gap-1 py-1 pr-3" data-marked={marks.selected.includes(report.id) || undefined}>
      <MarkBox marks={marks} id={report.id} name={nameOf(report)} />
      <span className="min-w-0 py-1.5"><span className="block font-medium">{nameOf(report)}</span>
        <span className="block text-xs text-muted-foreground">{[report.severity, report.by, formatSwedish(report.at), report.photos ? `${report.photos} bilder` : ""].filter(Boolean).join(" · ")}</span>
        {report.text ? <span className="block text-xs">{report.text}</span> : null}</span>
    </li>)}</ul>
  </div>;
}

/**
 * Förhandsvisningen bredvid Operatörskonton (2026-12-15): what the row does not say – the user name, how the account signs in and
 * every machine it sees (the row says only how many), and what is left to do when it sees none.
 */
function OperatorAccountPreview({ open, account, tree }: { open: ListSplitPane; account: Account | null; tree: View["tree"] }) {
  if (!account) return <ListPreviewPane kind="Operatörskonto" title="Operatörskonto" {...open} error="Kontot finns inte längre. Det kan ha tagits bort." testId="operator-account-pane" />;
  const machines = tree.filter((node) => account.nodeIds.includes(node.id));
  return <ListPreviewPane kind={`Operatörskonto · ${kindLabel(account)}`} title={account.name} {...open} badges={<StatusBadge active={account.active} />} testId="operator-account-pane"
    facts={[{ label: "Användarnamn", value: account.username }, { label: "Inloggning", value: account.kind === "microsoft" ? "Microsoft" : "Lösenord" }]}>
    {account.shared ? <p className="text-sm text-muted-foreground">Delat konto: frågar efter ”Ditt namn” vid varje anmälan.</p> : null}
    {account.needsMachines || !machines.length ? <p className="notice text-sm" data-testid="operator-account-pane-todo">{account.needsMachines ? NEEDS_MACHINES : "Inga maskiner. Kontot kan inte felanmäla något."}</p> : null}
    <PreviewRows title="Ser maskiner" rows={machines.map((node) => ({ id: node.id, name: node.path }))} testId="operator-account-pane-machines" />
  </ListPreviewPane>;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-sm">{children}</dd></div>;
}

/** Konton: the shared filter bar and one row per account; the row opens the account's own page. */
function AccountsCard({ accounts, personId }: { accounts: readonly Account[]; personId: string }) {
  const [query, setQuery] = useEntryState("operator-accounts.q", "");
  const [filter, setFilter] = useEntryState<AccountFilter>("operator-accounts.filter", "all");
  const prefs = useListPrefs("operator-accounts", personId, { sorts: ACCOUNT_SORTS });
  const counts: Record<AccountFilter, number> = { all: accounts.length, active: accounts.filter((item) => item.active).length, blocked: accounts.filter((item) => !item.active).length };
  const words = query.trim().toLocaleLowerCase("sv").split(/\s+/).filter(Boolean);
  const rows = accounts
    .filter((item) => filter === "all" || item.active === (filter === "active"))
    .filter((item) => { const text = `${item.name} ${item.username} ${kindLabel(item)} ${item.scopeLabel}`.toLocaleLowerCase("sv"); return words.every((word) => text.includes(word)); })
    .sort((a, b) => prefs.sort === "login" ? String(b.lastLoginAt ?? "").localeCompare(String(a.lastLoginAt ?? "")) || a.name.localeCompare(b.name, "sv") : a.name.localeCompare(b.name, "sv"));
  const line = (account: Account) => `${kindLabel(account)} · ser ${account.scopeLabel}${account.lastLoginAt ? ` · senast ${formatSwedish(account.lastLoginAt)}` : ""}`;
  return <Panel className="min-w-0" icon={Users} title="Konton" collapsible foldKey="operator-accounts" count={accounts.length} info="Ett delat konto (ett namn som Press 4) frågar efter ”Ditt namn” vid varje anmälan.">
    <ListFilterBar testId="operator-accounts" className="mb-3"
      chips={{ label: "Visa", chips: ACCOUNT_FILTERS.map((value) => ({ value, label: ACCOUNT_FILTER_LABEL[value], count: counts[value] })), value: filter, onChange: setFilter }}
      search={{ label: "Sök operatörskonto", placeholder: "Sök namn, typ eller maskin", value: query, onChange: setQuery, testId: "operator-accounts-search" }}
      sort={{ value: prefs.sort, options: ACCOUNT_SORT_OPTIONS, onChange: prefs.setSort }}
      view={{ value: prefs.view, onChange: prefs.setView }} />
    <div data-testid="operator-accounts">
      {!accounts.length ? <p className="text-sm text-muted-foreground">Inga operatörskonton än.</p>
        : !rows.length ? <div className="notice">Inget matchar urvalet. Ändra filter eller sökning.</div>
        : prefs.view === "cards" ? <ListCardGrid>{rows.map((account) => <ListCard key={account.id} testId="operator-account-row" href={operatorAccountHref(account.id)} icon={<AreaIcon area="admin" icon={HardHat} />}
          title={account.name} subtitle={line(account)} badges={<StatusBadge active={account.active} />}
          facts={[account.needsMachines ? { icon: Wrench, label: "Att göra", value: NEEDS_MACHINES } : null]} />)}</ListCardGrid>
        : <ListTable label="Operatörskonton" fluid grid={ACCOUNT_GRID} columns={[{ label: "Operatörskonto" }, { label: "Status" }, LIST_OPEN_COLUMN]}>{rows.map((account) => <ListTableLink key={account.id} grid={ACCOUNT_GRID} className="tap-card grid-cols-[minmax(0,1fr)_auto_1rem]" href={operatorAccountHref(account.id)} data-testid="operator-account-row">
          <span role="cell" className="flex min-w-0 items-center gap-3"><AreaIcon area="admin" icon={HardHat} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{account.name}</span>
            <span className="block truncate text-xs text-muted-foreground" title={line(account)}>{line(account)}</span>
            {account.needsMachines ? <span className="block text-xs font-medium text-amber-700 dark:text-amber-400">{NEEDS_MACHINES}</span> : null}
          </span></span>
          <span role="cell"><StatusBadge active={account.active} /></span>
          <span role="cell" className="flex justify-end"><RowChevron /></span>
        </ListTableLink>)}</ListTable>}
      <ShowMore always shown={rows.length} total={rows.length} noun="konton" />
    </div>
  </Panel>;
}

type Post = (input: Record<string, unknown>, done: string) => Promise<boolean>;

/** Felanmälan: the causes, where a report goes, the time until a sign-out, and the prepared AI switch. */
function Reports({ data, busy, post }: { data: View; busy: boolean; post: Post }) {
  const [causes, setCauses] = useState(data.settings.causes.join("\n"));
  const [minutes, setMinutes] = useState(String(data.settings.inactivityMinutes));
  const list = causes.split("\n").map((item) => item.trim()).filter(Boolean);
  const minutesValue = Number(minutes);
  const minutesProblem = !Number.isInteger(minutesValue) || minutesValue < INACTIVITY_MIN || minutesValue > INACTIVITY_MAX ? `Mellan ${INACTIVITY_MIN} och ${INACTIVITY_MAX} minuter.` : "";
  // Spara-regeln (2026-12-02): the causes and the time are a card of their own with Spara and the question before a way out;
  // the radio choice and the switch are saved at once and stand outside that card.
  const dirty = list.join("\n") !== data.settings.causes.join("\n") || minutes.trim() !== String(data.settings.inactivityMinutes);
  const [confirm, confirmElement] = useConfirm();
  useUnsavedGuard(dirty && !busy, confirm);
  return <Panel className="min-w-0" icon={Wrench} title="Felanmälan"><div className="space-y-3" data-testid="operator-settings">
    {confirmElement}
    <div role="radiogroup" aria-label="Felanmälan blir" className="grid gap-2">
      <span className="text-xs font-medium">Felanmälan blir</span>
      {INTAKES.map((intake) => <ChoiceCard key={intake} name="op-intake" value={intake} title={INTAKE_LABELS[intake as Intake]} checked={data.settings.intake === intake}
        description={intake === "approval" ? "Akut och Hög utanför arbetstid går alltid direkt till jouren." : undefined}
        onChange={() => { if (data.settings.intake !== intake) void post({ action: "settings", intake }, "Sparat."); }} disabled={busy} />)}
    </div>
    {data.product.aiTroubleshooting ? <SwitchRow id="op-ai" title="AI-felsökning före felanmälan" text="Beslut om säkerhet tas alltid av en person." info="Förslagen bygger på företagets historik och maskinens larm. Operatören kan hoppa över dem."
      checked={data.settings.aiTroubleshooting} disabled={busy} onCheckedChange={(on) => void post({ action: "settings", aiTroubleshooting: on }, on ? "AI-felsökning är på." : "AI-felsökning är av.")} /> : null}
    <div className="space-y-3 rounded-lg border p-3" data-testid="operator-settings-card">
      <Field id="op-causes" label="Orsaker" multiline value={causes} onChange={setCauses} info="En orsak per rad. Visas i den här ordningen." />
      <Field id="op-inactivity" label="Logga ut efter minuter utan aktivitet" type="number" value={minutes} onChange={setMinutes} error={minutesProblem || undefined} info={`Mellan ${INACTIVITY_MIN} och ${INACTIVITY_MAX}.`} />
      <Button type="button" size="sm" variant="outline" disabled={busy} disabledReason={!dirty ? "Inget är ändrat." : minutesProblem || (!list.length ? "Skriv minst en orsak." : null)}
        onClick={() => void post({ action: "settings", causes: list, inactivityMinutes: minutesValue }, "Felanmälan är sparad.")} data-testid="operator-settings-save">Spara orsaker och tid</Button>
    </div>
  </div></Panel>;
}

/**
 * Maskiner som syns: every machine that can be reported, with its link and its QR code. Skriv ut etiketter (2026-12-10) prints
 * the machines' codes with Workflow's shared label printing (features/labels/label-printing.tsx): A4, a label printer through its
 * driver, or straight to DYMO; one machine from its QR code, or several at once.
 */
function Machines({ data, notify }: { data: View; notify: (message: string, error?: boolean) => void }) {
  const [qr, setQr] = useState<{ id: string; name: string; link: string } | null>(null);
  const [printing, setPrinting] = useState<string[] | null>(null);
  const machines = data.tree.filter((node) => node.reportable);
  const linkOf = (id: string) => `${data.pageUrl}?maskin=${encodeURIComponent(id)}`;
  return <Panel className="min-w-0" icon={QrCode} title="Maskiner som syns" info="Här finns länken och QR-koden till varje maskin."
    actions={machines.length ? <Button type="button" variant="outline" onClick={() => setPrinting(machines.map((node) => node.id))} data-testid="operator-machine-labels"><Printer />Skriv ut etiketter</Button> : undefined}>
    {machines.length ? <ul className="divide-y rounded-lg border text-sm" data-testid="operator-machine-links">{machines.map((node) => {
      const link = linkOf(node.id);
      return <li key={node.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5"><span className="min-w-0 flex-1 basis-40 break-words">{node.path}</span>
        <span className="flex flex-wrap gap-1">
          <Button type="button" size="sm" variant="ghost" data-testid="operator-machine-qr" onClick={() => setQr({ id: node.id, name: node.path, link })}><QrCode />QR-kod</Button>
          <CopyButton value={link} size="sm" label="Kopiera länk" onCopied={() => notify("Länken är kopierad.")} />
        </span></li>;
    })}</ul> : <p className="text-sm text-muted-foreground">Inga maskiner än.</p>}
    <Modal open={Boolean(qr)} onOpenChange={(value) => { if (!value) setQr(null); }} title="QR-kod" size="compact">
      {qr ? <MachineQr name={qr.name} link={qr.link} onPrint={() => { setPrinting([qr.id]); setQr(null); }} /> : null}
    </Modal>
    <Modal open={Boolean(printing)} onOpenChange={(value) => { if (!value) setPrinting(null); }} title="Skriv ut etiketter" size="form">
      {printing ? <MachineLabels machines={machines} initial={printing} pageUrl={data.pageUrl} /> : null}
    </Modal>
  </Panel>;
}

/** The machines to print, ticked (all, or the one whose QR code was open), and the shared printing with its preview. */
function MachineLabels({ machines, initial, pageUrl }: { machines: View["tree"]; initial: string[]; pageUrl: string }) {
  const [chosen, setChosen] = useState(() => new Set(initial));
  const [codes, setCodes] = useState<Record<string, string>>({});
  const ids = machines.map((node) => node.id).join(",");
  // The same address as the machine's link and its QR code above, made here in the browser.
  useEffect(() => {
    let live = true;
    void Promise.all(ids.split(",").filter(Boolean).map(async (id) => [id, await qrSvgDataUrl(`${pageUrl}?maskin=${encodeURIComponent(id)}`)] as const)).then((pairs) => { if (live) setCodes(Object.fromEntries(pairs)); });
    return () => { live = false; };
  }, [ids, pageUrl]);
  const items = useMemo<LabelItem[]>(() => machines.filter((node) => chosen.has(node.id) && codes[node.id]).map((node) => {
    const above = node.path.endsWith(node.name) ? node.path.slice(0, -node.name.length).replace(/\s*›\s*$/, "") : "";
    return { key: node.id, title: node.name, details: [above, "Skanna för felanmälan"].filter(Boolean), qrSrc: codes[node.id], qrAlt: `QR-kod för ${node.path}`, testId: "operator-machine-label" };
  }), [machines, chosen, codes]);
  const toggle = (id: string, on: boolean) => setChosen((current) => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next; });
  return <LabelPrinter items={items} jobTitle="Maskiner" inDialog before={<ul className="grid max-h-48 gap-1 overflow-y-auto rounded-lg border p-2" data-testid="operator-machine-label-choice">
    {machines.map((node) => <li key={node.id}><CheckboxRow className="touch:min-h-11" checked={chosen.has(node.id)} onCheckedChange={(value) => toggle(node.id, value === true)} label={node.path} /></li>)}
  </ul>} />;
}

/** The QR code is drawn here in the browser, from the machine's link; its place is held while it is made. */
/** The route that sends the browser on to Microsoft (a full navigation, not a page of the app). */
const MICROSOFT_START = "/operator/api/microsoft/start";

function MachineQr({ name, link, onPrint }: { name: string; link: string; onPrint: () => void }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    void import("qrcode").then(({ default: QRCode }) => QRCode.toDataURL(link, { margin: 1, width: 240, errorCorrectionLevel: "M" })).then((url) => { if (live) setSrc(url); });
    return () => { live = false; };
  }, [link]);
  return <div className="grid justify-items-center gap-3" data-testid="operator-qr">
    <div className="qr-surface size-60 rounded-md border">{src ? (
      // eslint-disable-next-line @next/next/no-img-element -- a data address made here in the browser, scanned as it is
      <img src={src} alt={`QR-kod för ${name}`} className="size-full" />
    ) : null}</div>
    <p className="break-words text-center text-sm">{name}</p>
    <Button type="button" variant="outline" onClick={onPrint} data-testid="operator-machine-qr-print"><Printer />Skriv ut etikett</Button>
  </div>;
}

/** Inloggning med Microsoft: optional, folded as standard (open when the steps have just come back here). */
function MicrosoftGroup({ data, busy, post, open }: { data: View; busy: boolean; post: Post; open: boolean }) {
  const ms = data.settings.microsoft;
  const [groupId, setGroupId] = useState(ms.groupId ?? "");
  const [groupName, setGroupName] = useState(ms.groupName);
  const [confirm, confirmElement] = useConfirm();
  useUnsavedGuard((groupId.trim() !== (ms.groupId ?? "") || groupName.trim() !== (ms.groupName ?? "").trim()) && !busy, confirm);
  const step = (done: boolean, text: string) => <li className="flex items-start gap-2"><Badge variant="outline" className={indicatorBadge(done ? "success" : "neutral")}>{done ? "Klart" : "Kvar"}</Badge><span className="min-w-0 break-words">{text}</span></li>;
  return <Panel className="min-w-0" icon={LogIn} title="Inloggning med Microsoft" description="Valfritt, för företag med Microsoft 365." info="Medlemmar i en grupp i företagets Microsoft-katalog loggar in direkt och får ett operatörskonto som inte ser några maskiner förrän du väljer. Den som tas bort ur gruppen kommer inte in. Det gäller bara operatörerna, inte inloggningen till Workflow i övrigt." collapsible defaultCollapsed={!open}><div className="space-y-3" data-testid="operator-microsoft">
    <ol className="space-y-1.5 text-sm">
      {step(Boolean(ms.tenantId), ms.tenantId ? `Katalogen är kopplad (${ms.tenantId}).` : "Koppla katalogen: logga in med ett Microsoft-konto i företagets katalog.")}
      {step(Boolean(ms.consentAt), ms.consentAt ? "Katalogens administratör har gett medgivande." : "Katalogens administratör ger appen rätt att läsa gruppmedlemskap.")}
      {step(Boolean(ms.check?.ok), ms.check ? ms.check.message : "Välj grupp och kontrollera.")}
    </ol>
    <div className="flex flex-wrap gap-2">
      {/* A full navigation (a plain link): the route sends the browser on to Microsoft. Not a form (2026-11-26): the CSP's
          form-action 'self' also covers where a form's answer redirects, so an enforced policy would stop the step to Microsoft. */}
      <Button asChild variant="outline" size="sm"><a href={`${MICROSOFT_START}?connect=1`} data-full-navigation="" data-testid="operator-ms-connect">{ms.tenantId ? "Koppla igen" : "Koppla katalogen"}</a></Button>
      {ms.tenantId ? <Button asChild variant="outline" size="sm"><a href={`${MICROSOFT_START}?consent=1`} data-full-navigation="" data-testid="operator-ms-consent">Ge medgivande</a></Button> : null}
    </div>
    {/* Spara-regeln (2026-12-02): the group is a card of its own with Spara grupp; the switch below is saved at once. */}
    {ms.tenantId ? <div className="space-y-3 rounded-lg border p-3" data-testid="operator-ms-group">
      {confirmElement}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="op-ms-group" label="Gruppens objekt-id" value={groupId} onChange={setGroupId} placeholder="00000000-0000-0000-0000-000000000000" info="Finns under Grupper i Microsoft Entra." />
        <Field id="op-ms-group-name" label="Gruppens namn" value={groupName} onChange={setGroupName} info="Fylls i när du kontrollerar." />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy || !groupId.trim()} onClick={() => void post({ action: "microsoft", groupId: groupId.trim(), groupName: groupName.trim() }, "Gruppen är sparad.")}>Spara grupp</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy || !ms.groupId} onClick={() => void post({ action: "check_microsoft" }, "Kontrollerat.")}>Kontrollera</Button>
      </div>
    </div> : null}
    <SwitchRow id="op-ms-on" title="Operatörer får logga in med Microsoft" checked={ms.enabled} disabled={busy || !ms.tenantId || !ms.consentAt || !ms.groupId}
      reason={!ms.tenantId || !ms.consentAt || !ms.groupId ? "Koppla katalogen, ge medgivande och välj grupp först." : null}
      onCheckedChange={(on) => void post({ action: "microsoft", enabled: on }, on ? "Inloggning med Microsoft är på." : "Inloggning med Microsoft är av.")} />
  </div></Panel>;
}
