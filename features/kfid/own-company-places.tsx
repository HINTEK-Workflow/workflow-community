"use client";

import { useCallback, useState } from "react";
import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLoadEffect } from "@/lib/use-load-effect";
import { api } from "@/features/kfid/api";
import { invalidateCustomerOptions } from "@/features/kfid/customer-options";
import { CustomerCard } from "@/features/kfid/customer-card";
import { Panel } from "@/features/kfid/ui";
import { OWN_COMPANY_PLACES_TITLE } from "@/lib/workflow/own-company";

/**
 * Platser under Företag (2026-10-24: "Bygg likadant"; a part of its own in the settings menu, 2026-12-14): the company's own
 * places with the same tree, action card and information card as a customer's, chosen in a work order as Eget företag. They are
 * drawn here, beside the menu – before, a button that led to the customer page. The company's own record is made the first time
 * the part is opened (the server decides who may: the company's admin), so nothing is read before that.
 */
export function OwnCompanyPlaces({ open }: { open: boolean }) {
  return open ? <Places /> : null;
}

function Places() {
  const [id, setId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const own = await api<{ id: string }>("/api/workspace", { method: "POST", body: JSON.stringify({ action: "own_company" }) });
      invalidateCustomerOptions();
      setId(own.id);
    } catch (issue) { setError((issue as Error).message); }
  }, []);
  useLoadEffect(load);
  if (id) return <CustomerCard customerId={id} embedded />;
  return <Panel icon={MapPin} title={OWN_COMPANY_PLACES_TITLE}>
    {error ? <><p role="alert" className="text-sm text-destructive" data-testid="own-company-places-error">{error}</p><Button className="mt-4" variant="outline" onClick={() => void load()}>Försök igen</Button></>
      : <p role="status" className="text-sm text-muted-foreground">Hämtar platserna…</p>}
  </Panel>;
}
