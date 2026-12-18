"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/list-filter-bar";
import { api } from "@/features/kfid/api";
import type { CustomerItem } from "@/features/kfid/types";
import { machineChoices, machinePlace, maintenancePlacePath, whereKind, WHERE_KIND_LABELS, withMachine, withPlace, type MachinePlace, type WhereKind, type WhereValue } from "@/lib/workflow/work-order-where";
import { CustomerField } from "./customer-field";
import { useModuleOn } from "./use-modules";

type Part = { id: string; parentId: string | null; placeId: string | null; customerId: string | null; name: string; marking: string; isActive: boolean; latitude?: number | null; longitude?: number | null };
type Place = { id: string; parentId: string | null; name: string; latitude?: number | null; longitude?: number | null };
type Tree = { parts: Part[]; places: Place[]; canEdit: boolean };

const label = "space-y-2 text-xs font-medium text-muted-foreground";

/** Underhåll's machines and places, read once while the choice is shown (Cloud). */
function useMachineTree(enabled: boolean) {
  const [tree, setTree] = useState<Tree | null>(null);
  const [failed, setFailed] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    api<Tree>("/api/maintenance?part=tree").then((result) => { if (active) { setTree(result); setFailed(""); } }).catch((issue) => { if (active) setFailed((issue as Error).message); });
    return () => { active = false; };
  }, [enabled, revision]);
  return { tree, failed, reload: () => setRevision((value) => value + 1) };
}

/**
 * En maskin i Underhåll som plats (2026-12-02, beslut 2): the company's machines and their parts with where each machine
 * stands, and Ny maskin – a name and its place – made right here (through Underhåll's own save, with its rights). Choosing one
 * makes the machine's place the work's place; the work order then shows in the machine's history.
 */
export function MachineChoice({ id, value, onChange, disabled = false, enabled = true, onPlace }: {
  id: string;
  value: string | null;
  onChange: (machine: { id: string; customerId: string | null } | null) => void;
  disabled?: boolean;
  /** Read the machines only while the choice is shown. */
  enabled?: boolean;
  /** Where the chosen machine stands, once the machines are read (the page's Navigera and Bilkostnad). */
  onPlace?: (place: MachinePlace | null) => void;
}) {
  const { tree, failed, reload } = useMachineTree(enabled);
  const choices = useMemo(() => tree ? machineChoices(tree.parts, tree.places, value) : [], [tree, value]);
  const spot = useMemo(() => tree && value ? machinePlace(tree.parts, tree.places, value) : null, [tree, value]);
  useEffect(() => { onPlace?.(spot); }, [spot, onPlace]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [placeId, setPlaceId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pick = (partId: string) => { const part = tree?.parts.find((item) => item.id === partId); onChange(part ? { id: part.id, customerId: part.customerId } : null); };
  const create = async () => {
    if (!name.trim()) { setError("Skriv maskinens namn."); return; }
    setBusy(true); setError("");
    try {
      const created = await api<{ id: string }>("/api/maintenance", { method: "POST", body: JSON.stringify({ action: "create_part", part: { name: name.trim(), placeId: placeId || null } }) });
      onChange({ id: created.id, customerId: null });
      setAdding(false); setName(""); setPlaceId("");
      reload();
    } catch (issue) { setError((issue as Error).message); } finally { setBusy(false); }
  };
  return <div className="grid gap-2" data-testid={`${id}-machine`}>
    <label className={label}>Maskin
      <select id={`${id}-machine-select`} className="form-select" value={value ?? ""} disabled={disabled || !tree} onChange={(event) => event.target.value ? pick(event.target.value) : onChange(null)} data-testid={`${id}-machine-select`}>
        <option value="">{tree ? "Välj maskin" : "Hämtar maskinerna…"}</option>
        {value && tree && !choices.some((item) => item.id === value) ? <option value={value}>Maskinen</option> : null}
        {choices.map((item) => <option key={item.id} value={item.id}>{`${" ".repeat(item.depth)}${item.label}`}</option>)}
      </select>
      {failed ? <span role="alert" className="block font-normal text-destructive">{failed}</span> : null}
      {spot?.placePath ? <span className="block font-normal" data-testid={`${id}-machine-place-path`}>Står i {spot.placePath}</span> : null}
    </label>
    {tree?.canEdit && !disabled ? adding ? <fieldset className="field-group grid gap-3 rounded-lg border p-3 sm:grid-cols-2" data-testid={`${id}-machine-new`}>
      <legend className="px-1 text-xs font-semibold text-muted-foreground">Ny maskin</legend>
      <label className={label}>Namn<Input value={name} maxLength={120} placeholder="T.ex. Truck 3" onChange={(event) => setName(event.target.value)} data-testid={`${id}-machine-name`} /></label>
      <label className={label}>Var den står
        <select className="form-select" value={placeId} onChange={(event) => setPlaceId(event.target.value)} data-testid={`${id}-machine-place`}>
          <option value="">Utan plats</option>
          {tree.places.map((place) => <option key={place.id} value={place.id}>{maintenancePlacePath(tree.places, place.id)}</option>)}
        </select>
      </label>
      {error ? <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="button" size="sm" disabled={busy} onClick={() => void create()} data-testid={`${id}-machine-create`}>Skapa maskin</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => { setAdding(false); setError(""); }}>Avbryt</Button>
      </div>
    </fieldset> : <Button type="button" size="sm" variant="outline" className="justify-self-start" onClick={() => setAdding(true)} data-testid={`${id}-machine-add`}><Plus />Ny maskin</Button> : null}
  </div>;
}

/**
 * Var (2026-12-02, beslut 2): where the work is done – a customer's place, or (with Underhåll in Cloud) a machine, also a new
 * one made here. One field: choosing one kind lets the other go. Used by Ny driftrond; the work order's own page has the customer and
 * place in its Grunduppgifter and the machine beside them (WorkOrderMachineField).
 */
export function WhereField({ id, value, onChange, customers, disabled = false, machines = true, search = true }: {
  id: string;
  value: WhereValue;
  onChange: (value: WhereValue) => void;
  customers: CustomerItem[];
  disabled?: boolean;
  /** A machine can be chosen (Cloud and the demo with Underhåll on; a Local file has no Underhåll). */
  machines?: boolean;
  /** The server's customer search (Cloud and the demo); Local chooses among the file's customers. */
  search?: boolean;
}) {
  const upkeep = useModuleOn("upkeep");
  const machineOn = machines && upkeep;
  const [kind, setKind] = useState<WhereKind>(() => whereKind(value));
  const shownKind = machineOn ? kind : "place";
  return <div className="grid gap-3 sm:col-span-2" data-testid={`${id}-where`}>
    {machineOn ? <div className="grid content-start gap-1.5"><span className="text-xs font-medium text-muted-foreground">Var</span>
      <Segmented label="Var" value={shownKind} testId={`${id}-where-kind`} onChange={(next) => { setKind(next); if (next === "place" && value.machinePartId) onChange(withMachine(value, null)); }}
        options={(["place", "machine"] as const).map((item) => ({ value: item, label: WHERE_KIND_LABELS[item] }))} />
    </div> : null}
    {shownKind === "place" ? <div className="grid gap-4 sm:grid-cols-2">
      <CustomerField id={id} customers={customers} customerId={value.customerId} facilityId={value.facilityId} disabled={disabled} search={search}
        onChange={(next) => onChange(withPlace(next.customerId, next.facilityId))} />
    </div> : <MachineChoice id={id} value={value.machinePartId} disabled={disabled} onChange={(machine) => onChange(withMachine(value, machine))} />}
  </div>;
}

/** The machine beside a work order's customer and place (its Grunduppgifter): choosing one lets the customer's place go. */
export function WorkOrderMachineField({ id, value, onChange, disabled = false, onPlace }: { id: string; value: string | null; onChange: (machine: { id: string; customerId: string | null } | null) => void; disabled?: boolean;
  /** Where the chosen machine stands (Navigera and Bilkostnad on the page). */
  onPlace?: (place: MachinePlace | null) => void }) {
  const upkeep = useModuleOn("upkeep");
  const [open, setOpen] = useState(Boolean(value));
  if (!upkeep) return null;
  if (!open && !value) return <div className="field-stack grid-cols-1"><span>Maskin (valfritt)</span><Button type="button" variant="outline" className="w-fit max-w-full" disabled={disabled} onClick={() => setOpen(true)} data-testid={`${id}-machine-open`}>Görs vid en maskin i Underhåll</Button></div>;
  return <div className="grid gap-2" data-testid={`${id}-where-machine`}>
    <MachineChoice id={id} value={value} disabled={disabled} onChange={onChange} onPlace={onPlace} />
    {value ? <p className="text-xs text-muted-foreground">Maskinens plats är arbetsorderns plats, och arbetsordern syns i maskinens historik.</p> : null}
  </div>;
}
