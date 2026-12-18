"use client";

import { ShowMore } from "@/features/kfid/ui";
import { useCallback, useState } from "react";
import { Pencil, Plus, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { RemoveButton } from "@/components/ui/remove-button";
import { useLoadEffect } from "@/lib/use-load-effect";
import { announce } from "@/lib/workflow/toast";
import { WORK_GROUP_NAME_MAX, workGroupProblem, type WorkGroupView } from "@/lib/workflow/work-groups";
import { api } from "./api";
import { useConfirm } from "./confirm";
import { DialogActions, Empty, Field, Modal, Panel, RowsSkeleton } from "./ui";

/** `demo`: the public demo, where no group can be made (a group decides who gets jobs everywhere in Workflow, ärende #54). */
type Groups = { groups: WorkGroupView[]; canEdit: boolean; demo?: boolean };
type Person = { id: string; name: string };

/**
 * Grupper under Användare (2026-12-04, lib/workflow/work-groups.ts): the company's groups, e.g. Snickare and Elektriker, with
 * who is in each and the optional Gruppansvarig. Only an admin sees the page and changes them (the server checks it again). A group
 * decides who gets a job – never what anyone may do – so the panel says so in its description.
 */
export function WorkGroupsPanel({ people }: { /** The company's active people, by name. */ people: Person[] }) {
  const [data, setData] = useState<Groups | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<WorkGroupView | "new" | null>(null);
  const [confirm, confirmElement] = useConfirm();
  const load = useCallback(async () => {
    try { setData(await api<Groups>("/api/work-groups")); setError(""); } catch (cause) { setError((cause as Error).message); }
  }, []);
  useLoadEffect(load);
  const remove = async (group: WorkGroupView) => {
    if (!(await confirm({ title: `Ta bort ${group.name}?`, message: "Jobb som ingen i gruppen har tagit får ingen ansvarig. Jobb som någon har tagit behåller sin ansvariga.", confirmLabel: "Ta bort", tone: "danger" }))) return;
    try { await api("/api/work-groups", { method: "POST", body: JSON.stringify({ action: "delete", id: group.id }) }); announce(`${group.name} är borttagen.`); await load(); }
    catch (cause) { announce((cause as Error).message, true); }
  };
  return <Panel icon={UsersRound} title="Grupper" collapsible foldKey="work-groups" count={data ? data.groups.length : undefined} description="Välj en grupp som ansvarig i arbetsordrar, driftronder, underhållsplaner, avvikelser och bokningar. Gruppen styr vem som får jobbet, inte vad personerna får göra."
    actions={data?.canEdit ? <Button type="button" size="sm" variant="outline" onClick={() => setEditing("new")} data-testid="work-group-new"><Plus />Ny grupp</Button> : null}>
    <div data-testid="work-groups">
      {confirmElement}
      {error ? <p role="alert" className="notice text-destructive">{error}</p>
        : !data ? <RowsSkeleton rows={2} label="Hämtar grupperna…" />
        : !data.groups.length ? (data.demo
          ? <Empty compact title="Grupper går inte att prova i demot" description="I Workflow skapar administratören grupper här, till exempel Snickare eller Elektriker, och väljer vilka som är med." />
          : <Empty compact title="Inga grupper än" description={data.canEdit ? "Skapa till exempel Snickare eller Elektriker och välj vilka som är med." : "Administratören skapar grupper här, till exempel Snickare eller Elektriker."} />)
        : <ul className="-mx-4 divide-y border-y text-sm">{data.groups.map((group) => <li key={group.id} className="flex flex-wrap items-start gap-2 px-4 py-3" data-testid="work-group">
          <span className="min-w-0 flex-1 basis-56">
            <span className="block font-semibold [overflow-wrap:anywhere]">{group.name}</span>
            <span className="block text-xs text-muted-foreground">{[`${group.members.length} ${group.members.length === 1 ? "person" : "personer"}`, group.leadName ? `Gruppansvarig ${group.leadName}` : "Ingen gruppansvarig"].join(" · ")}</span>
            {group.members.length ? <span className="mt-1 block text-xs [overflow-wrap:anywhere]">{group.members.map((member) => member.name).join(", ")}</span> : null}
          </span>
          {data.canEdit ? <span className="flex items-center gap-1">
            <Button type="button" size="sm" variant="outline" onClick={() => setEditing(group)} data-testid="work-group-edit"><Pencil />Redigera</Button>
            <RemoveButton size="icon-sm" label={`Ta bort ${group.name}`} onClick={() => void remove(group)} />
          </span> : null}
        </li>)}</ul>}
      {data ? <ShowMore shown={data.groups.length} noun="grupper" /> : null}
      {editing ? <WorkGroupDialog group={editing === "new" ? null : editing} people={people} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await load(); }} /> : null}
    </div>
  </Panel>;
}

/** Ny grupp and Ändra: the name, who is in it (ticked) and the Gruppansvarig among them. */
function WorkGroupDialog({ group, people, onClose, onSaved }: { group: WorkGroupView | null; people: Person[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(group?.name ?? "");
  const [memberIds, setMemberIds] = useState<string[]>(group?.members.map((member) => member.id) ?? []);
  const [leadUserId, setLeadUserId] = useState(group?.leadUserId ?? "");
  const [busy, setBusy] = useState(false);
  // Someone in the group who is no longer listed (left the company) is not shown; the server drops them anyway.
  const choosable = people;
  const lead = memberIds.includes(leadUserId) ? leadUserId : "";
  const toggle = (id: string, on: boolean) => setMemberIds((current) => on ? [...new Set([...current, id])] : current.filter((value) => value !== id));
  const problem = !name.trim() ? "Ge gruppen ett namn först." : workGroupProblem({ leadUserId: lead || null, memberIds });
  const save = async () => {
    setBusy(true);
    try {
      await api("/api/work-groups", { method: "POST", body: JSON.stringify({ action: "save", group: { ...(group ? { id: group.id, version: group.version } : {}), name, leadUserId: lead || null, memberIds } }) });
      announce(group ? "Gruppen är sparad." : `${name.trim()} är skapad.`);
      await onSaved();
    } catch (cause) { announce((cause as Error).message, true); } finally { setBusy(false); }
  };
  const members = choosable.filter((person) => memberIds.includes(person.id));
  return <Modal open onOpenChange={(next) => { if (!next) onClose(); }} title={group ? `Ändra ${group.name}` : "Ny grupp"} size="form">
    <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void save(); }} data-testid="work-group-form">
      <Field id="work-group-name" label="Namn" required value={name} placeholder="Till exempel Snickare" onChange={(value) => setName(value.slice(0, WORK_GROUP_NAME_MAX))} />
      <fieldset className="grid gap-1">
        <legend className="mb-1 text-sm font-medium">Vilka är med</legend>
        {choosable.length ? choosable.map((person) => <CheckboxRow key={person.id} id={`work-group-member-${person.id}`} label={person.name} checked={memberIds.includes(person.id)}
          onCheckedChange={(value) => toggle(person.id, value === true)} data-testid="work-group-member" />) : <p className="text-sm text-muted-foreground">Inga aktiva användare.</p>}
        <p className="text-xs text-muted-foreground">En person kan vara med i flera grupper.</p>
      </fieldset>
      <Field id="work-group-lead" label="Gruppansvarig" value={lead} options={["", ...members.map((person) => person.id)]} optionLabels={Object.fromEntries([["", "Ingen"], ...members.map((person) => [person.id, person.name])])}
        onChange={setLeadUserId} help="Valfritt. Får påminnelserna när ingen har tagit ett jobb eller när det är försenat, och kan dela ut gruppens jobb. Utan gruppansvarig går påminnelserna till administratörerna." />
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: group ? "Spara" : "Skapa", type: "submit", busy, busyLabel: "Sparar…", disabledReason: problem, testId: "work-group-save" }} />
    </form>
  </Modal>;
}
