"use client";

import { ShowMore } from "@/features/kfid/ui";
import { useCallback, useState } from "react";
import { Pencil, Plus, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { listMarksHead, markFirst, markOne, MarkBox, MarkedButton } from "@/components/list-marks";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { useLoadEffect } from "@/lib/use-load-effect";
import { cn } from "@/lib/utils";
import { announce } from "@/lib/workflow/toast";
import { WORK_GROUP_NAME_MAX, workGroupProblem, type WorkGroupView } from "@/lib/workflow/work-groups";
import { api } from "./api";
import { useConfirm } from "./confirm";
import { DialogActions, Empty, Field, Modal, Panel, RowsSkeleton } from "./ui";
import { markedNames, useListMarks } from "./use-list-marks";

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
  // Markera flera (2026-12-21: never a button on each row): Redigera and Ta bort once, in the list's head.
  const list = useListMarks({ items: data?.groups ?? [], idOf: (group) => group.id, nameOf: (group) => group.name, can: () => Boolean(data?.canEdit) });
  const { marked } = list;
  const remove = () => list.run({ confirm, noun: ["grupp", "grupper"], after: load,
    question: marked.length === 1 ? { title: `Ta bort ${marked[0]!.name}?`, message: "Uppgifter som ingen i gruppen har tagit får ingen ansvarig. Uppgifter som någon har tagit behåller sin ansvariga.", confirmLabel: "Ta bort", tone: "danger" }
      : { title: `Ta bort ${marked.length} grupper?`, message: "Uppgifter som ingen i grupperna har tagit får ingen ansvarig. Uppgifter som någon har tagit behåller sin ansvariga.", list: markedNames(marked.map((group) => group.name)), confirmLabel: "Ta bort", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => api("/api/work-groups", { method: "POST", body: JSON.stringify({ action: "delete", id }) })) });
  const marksHead = listMarksHead({ marks: list.marks, testId: "work-groups", actions: <>
    <MarkedButton icon={Pencil} reason={markOne(marked.length, "en grupp")} busy={list.busy} onClick={() => setEditing(marked[0]!)} testId="work-groups-edit-marked">Redigera</MarkedButton>
    <MarkedButton danger reason={marked.length ? null : markFirst("grupper")} busy={list.busy} onClick={() => void remove()} testId="work-groups-remove-marked">Ta bort</MarkedButton>
  </> });
  return <Panel icon={UsersRound} title="Grupper" collapsible foldKey="work-groups" count={data ? data.groups.length : undefined} description="Välj en grupp som ansvarig i arbetsordrar, driftronder, underhållsplaner, avvikelser och bokningar. Gruppen styr vem som får uppgiften, inte vad personerna får göra."
    actions={data?.canEdit ? <Button type="button" size="sm" variant="outline" onClick={() => setEditing("new")} data-testid="work-group-new"><Plus />Ny grupp</Button> : null}>
    <div data-testid="work-groups">
      {confirmElement}
      {error ? <p role="alert" className="notice text-destructive">{error}</p>
        : !data ? <RowsSkeleton rows={2} label="Hämtar grupperna…" />
        : !data.groups.length ? (data.demo
          ? <Empty compact title="Grupper går inte att prova i demot" description="I Workflow skapar administratören grupper här, till exempel Snickare eller Elektriker, och väljer vilka som är med." />
          : <Empty compact title="Inga grupper än" description={data.canEdit ? "Skapa till exempel Snickare eller Elektriker och välj vilka som är med." : "Administratören skapar grupper här, till exempel Snickare eller Elektriker."} />)
        : <div className="-mx-4 border-y text-sm">{marksHead}<ul className="divide-y">{data.groups.map((group) => <li key={group.id} className={cn("flex items-center gap-1 pr-4", data.canEdit ? "py-2" : "py-3 pl-4")} data-marked={list.marks.selected.includes(group.id) || undefined} data-testid="work-group">
          <MarkBox marks={list.marks} id={group.id} name={group.name} />
          <span className="min-w-0 flex-1">
            {data.canEdit ? <button type="button" className="block text-left font-semibold [overflow-wrap:anywhere] hover:text-primary touch:min-h-11" onClick={() => setEditing(group)}>{group.name}</button>
              : <span className="block font-semibold [overflow-wrap:anywhere]">{group.name}</span>}
            <span className="block text-xs text-muted-foreground">{[`${group.members.length} ${group.members.length === 1 ? "person" : "personer"}`, group.leadName ? `Gruppansvarig ${group.leadName}` : "Ingen gruppansvarig"].join(" · ")}</span>
            {group.members.length ? <span className="mt-1 block text-xs [overflow-wrap:anywhere]">{group.members.map((member) => member.name).join(", ")}</span> : null}
          </span>
        </li>)}</ul></div>}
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
        onChange={setLeadUserId} help="Valfritt. Får påminnelserna när ingen har tagit en uppgift eller när den är förfallen, och kan dela ut gruppens uppgifter. Utan gruppansvarig går påminnelserna till administratörerna." />
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: group ? "Spara" : "Skapa", type: "submit", busy, busyLabel: "Sparar…", disabledReason: problem, testId: "work-group-save" }} />
    </form>
  </Modal>;
}
