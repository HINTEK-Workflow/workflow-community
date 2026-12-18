"use client";

import { useState } from "react";
import { HandHelping, UserRoundCheck, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/features/kfid/api";
import { DialogActions, Field, Modal } from "@/features/kfid/ui";
import { announce } from "@/lib/workflow/toast";
import type { WorkGroupView } from "@/lib/workflow/work-groups";

/**
 * Grupper (2026-12-04): the notice on a group's job that nobody has taken yet. "Jag tar den" makes the person the only
 * responsible (the job leaves the others' Mina); Dela ut, for the Gruppansvarig or an admin, gives it to one of the group's members.
 * The server decides both (lib/workflow/group-jobs-server.ts); a refusal is shown as it comes.
 */
export function GroupJobNotice({ taskId, group, canTake, canHandOut, busy = false, onDone }: {
  taskId: string; group: Pick<WorkGroupView, "id" | "name" | "members">;
  canTake: boolean; canHandOut: boolean; busy?: boolean; onDone: () => void | Promise<void>;
}) {
  const [working, setWorking] = useState(false);
  const [handing, setHanding] = useState(false);
  const take = async () => {
    setWorking(true);
    try { await api("/api/workflow-tasks", { method: "POST", body: JSON.stringify({ action: "take", id: taskId }) }); announce("Jobbet är ditt nu."); await onDone(); }
    catch (cause) { announce((cause as Error).message, true); } finally { setWorking(false); }
  };
  return <div className="notice flex flex-wrap items-center gap-2" role="status" data-testid="group-job-notice">
    <UsersRound className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    <span className="min-w-0 flex-1 text-sm">Jobbet är tilldelat gruppen {group.name}. Ingen har tagit det än.</span>
    {canTake ? <Button type="button" size="sm" onClick={() => void take()} disabled={busy || working} data-testid="group-job-take"><UserRoundCheck />Jag tar den</Button> : null}
    {canHandOut ? <Button type="button" size="sm" variant="outline" onClick={() => setHanding(true)} disabled={busy || working} data-testid="group-job-hand-out"><HandHelping />Dela ut</Button> : null}
    {handing ? <HandOutDialog taskId={taskId} group={group} onClose={() => setHanding(false)} onDone={async () => { setHanding(false); await onDone(); }} /> : null}
  </div>;
}

/** Dela ut: one of the group's members gets the job. */
function HandOutDialog({ taskId, group, onClose, onDone }: { taskId: string; group: Pick<WorkGroupView, "name" | "members">; onClose: () => void; onDone: () => Promise<void> }) {
  const [userId, setUserId] = useState(group.members[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api("/api/workflow-tasks", { method: "POST", body: JSON.stringify({ action: "hand_out", id: taskId, userId }) });
      announce(`Jobbet är utdelat till ${group.members.find((member) => member.id === userId)?.name ?? "personen"}.`);
      await onDone();
    } catch (cause) { announce((cause as Error).message, true); } finally { setBusy(false); }
  };
  return <Modal open onOpenChange={(next) => { if (!next) onClose(); }} title="Dela ut jobbet" size="compact">
    <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void save(); }} data-testid="group-job-hand-out-form">
      <Field id="group-job-person" label={`Vem i ${group.name} gör jobbet`} value={userId} options={group.members.map((member) => member.id)} optionLabels={Object.fromEntries(group.members.map((member) => [member.id, member.name]))} onChange={setUserId} />
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: "Dela ut", type: "submit", busy, busyLabel: "Sparar…", disabledReason: userId ? null : "Gruppen har inga medlemmar.", testId: "group-job-hand-out-save" }} />
    </form>
  </Modal>;
}
