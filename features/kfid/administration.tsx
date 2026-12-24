"use client";
import { sealWorkspaceCache } from "@/lib/workflow/workspace-cache";
import { formatSwedish } from "@/lib/swedish-time";
import { legalVersionLabel } from "@/lib/legal-version";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Building2, FileText, CheckCircle2, ChevronDown, Save, Undo2 } from "lucide-react";
import { FormSection, FormSections, FORM_SECTION_GRID } from "@/components/form-section";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox-row";
import { Panel, Field, Empty } from "./ui";
import { useConfirm } from "./confirm";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";
import { CompanyDetailsFields, CompanyGapsNote, type CompanyDetailsGroup } from "./company-details-form";
import { api } from "./api";
import { blankCompanyProfile as blankProfile, blankCompanyPlace, companyDocumentGaps, type CompanyPlace } from "@/lib/kfid/company";
import { usePlaceLocationFields } from "@/features/workflow/place-location-fields";
import { LegalDocumentContent } from "@/components/legal-document";
import { useInstance } from "@/components/instance-provider";
import { useLoadEffect } from "@/lib/use-load-effect";
import { PageHeader } from "@/components/page-shell";
import { SettingsPart, useSettingsOpenPart } from "@/features/workflow/section-tabs";
import { OwnCompanyPlaces } from "./own-company-places";
// Workflow AI lives in ee/ (not in the community edition, 2026-09-30); without it this is null.
type Company = {
  id: string;
  name: string;
  isActive: boolean;
  storageMode: "LOCAL" | "HINTEK_CLOUD";
  profile: Partial<typeof blankProfile>;
  wallet: { balance: number } | null;
  /** How many members and open invitations (Visa fler, 2026-12-06: counted in the database; Användare reads them a page at a time). */
  _count: { customers: number; workflowTasks: number; members?: number; invitations?: number };
};
type Data = {
  organizations: Company[];
  activeOrganizationId: string | null;
  superadmin: boolean;
  invitationDeliveryEnabled: boolean;
  events: { id: string; action: string; detail: string; createdAt: string }[];
  eventCount?: number;
};
type LegalDocument = {
  id: string;
  type: "TERMS" | "PRIVACY" | "DPA" | "CREDIT_TERMS" | "BETA";
  scope: "INDIVIDUAL" | "ORGANIZATION";
  version: string;
  title: string;
  content: string;
  contentHash: string;
  validFrom: string | null;
  acceptedAt: string | null;
  canAccept: boolean;
  acceptHelp: string | null;
  required: boolean;
};

export function LegalPanel({
  notify,
  gate = false,
  folds = true,
  onAccepted,
}: {
  notify: (text: string, error?: boolean) => void;
  gate?: boolean;
  /** Folded once everything is accepted; a part of its own in the settings menu stands open. */
  folds?: boolean;
  onAccepted?: () => Promise<void> | void;
}) {
  const [documents, setDocuments] = useState<LegalDocument[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const result = await api<{ documents: LegalDocument[] }>("/api/legal");
      setDocuments(result.documents);
    } catch (error) {
      notify((error as Error).message, true);
      setDocuments([]);
    }
  }, [notify]);
  useLoadEffect(load);
  const visibleDocuments = gate
    ? documents?.filter((document) => document.required)
    : documents;
  const pendingDocuments =
    visibleDocuments?.filter((document) => !document.acceptedAt) ?? [];

  async function acceptDocuments(items: LegalDocument[]) {
    setBusyId(items.length > 1 ? "ALL" : items[0]?.id ?? null);
    try {
      for (const document of items) {
        await api("/api/legal", {
          method: "POST",
          body: JSON.stringify({
            action: "accept",
            documentId: document.id,
            contentHash: document.contentHash,
          }),
        });
      }
      notify(
        items.some((document) => document.type === "PRIVACY")
          ? "Godkännanden och bekräftelser har sparats."
          : "Dokumentversionen är godkänd.",
      );
      await load();
      await onAccepted?.();
    } catch (error) {
      notify((error as Error).message, true);
    } finally {
      setBusyId(null);
    }
  }

  return (
    // Compact list (2026-09-26): reading is the user's choice, so documents stay folded behind a small link.
    // Outside the gate the panel itself is folded once everything is accepted.
    <Panel
      title={gate ? "Godkänn juridiska dokument" : "Juridiska dokument"}
      description={!gate && visibleDocuments?.length ? `${visibleDocuments.filter((document) => document.acceptedAt).length} av ${visibleDocuments.length} godkända` : undefined}
      collapsible={!gate && folds}
      defaultCollapsed={!gate && folds && Boolean(visibleDocuments?.length) && pendingDocuments.length === 0}
      key={!gate && documents ? "loaded" : "loading"}
    >
      <p className="page-description mb-3 text-xs">
        {gate
          ? "Företagets admin godkänner tjänstevillkoren och varje användare bekräftar integritetspolicyn. serverlagring kräver även företagets DPA. Godkännandet sparas mot exakt dokumentversion."
          : "Tjänstevillkoren godkänns för företaget och integritetspolicyn bekräftas av var och en. DPA krävs bara med serverlagring."}
      </p>
      {documents === null ? (
        <p className="text-sm text-muted-foreground">Hämtar dokument…</p>
      ) : visibleDocuments?.length === 0 ? (
        <Empty
          title="Inga publicerade dokument"
          description="Inga villkor, integritetsdokument eller personuppgiftsbiträdesavtal har publicerats ännu."
        />
      ) : (
        <div className="divide-y rounded-xl border">
          {visibleDocuments?.map((document) => (
            <article key={document.id} className="px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className={document.acceptedAt ? "text-emerald-600" : "text-primary"}>
                    {document.acceptedAt ? (
                      <CheckCircle2 className="size-4" />
                    ) : (
                      <FileText className="size-4" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold">
                      {document.title}
                      {document.required ? <span className="rounded-full border px-2 py-px text-xs font-medium text-muted-foreground">Krävs</span> : null}
                    </h3>
                    {/* "Gäller från <datum> · version N" (2026-10-07), never the raw version string. */}
                    <p className="mt-1 text-xs text-muted-foreground" data-testid="legal-version">{legalVersionLabel(document)}</p>
                  </div>
                </div>
                {document.acceptedAt ? (
                  <span className="text-xs text-emerald-700 dark:text-emerald-300">
                    {document.type === "PRIVACY" ? "Tagit del " : "Godkänt "}
                    {formatSwedish(document.acceptedAt, { dateStyle: "short", timeStyle: "short" })}
                  </span>
                ) : (
                  <Button
                    size="sm"
                    className="w-full sm:w-auto"
                    disabled={!document.canAccept || busyId === document.id}
                    onClick={() => void acceptDocuments([document])}
                  >
                    {document.type === "PRIVACY"
                      ? "Bekräfta att jag har tagit del"
                      : document.scope === "ORGANIZATION"
                        ? "Godkänn för företaget"
                        : "Godkänn versionen"}
                  </Button>
                )}
              </div>
              <details className="group mt-1.5 pl-7">
                <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1 rounded text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">Visa dokumentet</span>
                  <span className="hidden group-open:inline">Dölj dokumentet</span>
                  <ChevronDown
                    aria-hidden="true"
                    className="size-4 shrink-0 transition-transform group-open:rotate-180"
                  />
                </summary>
                <div className="mt-2 max-h-96 overflow-y-auto rounded-lg border bg-muted/30 px-4 py-4">
                  <LegalDocumentContent content={document.content} />
                </div>
              </details>
              {document.acceptHelp && !document.acceptedAt ? (
                <p className="mt-1 pl-7 text-xs text-muted-foreground">
                  {document.acceptHelp}
                </p>
              ) : null}
            </article>
          ))}
          {gate && pendingDocuments.length > 1 ? (
            <div className="flex justify-end px-4 py-3">
              <Button
                disabled={
                  busyId !== null ||
                  pendingDocuments.some((document) => !document.canAccept)
                }
                onClick={() => void acceptDocuments(pendingDocuments)}
              >
                Bekräfta alla och fortsätt
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </Panel>
  );
}
/**
 * Företagets plats in Företagsuppgifter (2026-10-24: "bara en kartnål och adressen"): the company's own address and
 * pin with the same address field and map as a customer's place (usePlaceLocationFields) – no objects, no tree. Saved in
 * the profile with the rest of Företagsuppgifter (company_save), so the same rights apply.
 */
function CompanyPlaceFields({ value, onChange, name, onErrorChange }: { value: CompanyPlace; onChange: (value: CompanyPlace) => void; name: string; onErrorChange: (error: boolean) => void }) {
  const { addressFields, positionFieldset, positionError } = usePlaceLocationFields({ value, onChange, name, pinLabel: name || "Företaget", mapLabel: "Karta för företagets plats", testIdPrefix: "company-place", flat: true });
  useEffect(() => { onErrorChange(Boolean(positionError)); }, [positionError, onErrorChange]);
  return <FormSection title="Företagets plats" description="Adressen och kartnålen för er egen adress."><div className="space-y-4" role="group" aria-label="Företagets plats" data-testid="company-place">
    {/* An address and coordinates never need the card's whole width; the map takes it. */}
    <div className="max-w-[30rem] space-y-4">{addressFields}</div>
    <div className="[&_[data-testid=company-place-coordinates]]:sm:max-w-[13rem]">{positionFieldset}</div>
  </div></FormSection>;
}
type CompanySave = { name: string; isActive: boolean; storageMode: Company["storageMode"]; profile: typeof blankProfile };
const companyValues = (company: Company): CompanySave => ({ name: company.name, isActive: company.isActive, storageMode: company.storageMode,
  profile: { ...blankProfile, ...company.profile, place: { ...blankCompanyPlace, ...company.profile.place } } });

/**
 * Företagsuppgifter, the form itself on the part's page (2026-12-14: "Allt skall vara i menyn. Inga knappar i korten som leder
 * någon annanstans"); before, a card with a button that opened the form as a page without the settings menu. What the company
 * is comes first, how its data is stored last. One form in ONE card with its parts under each other (2026-12-21:
 * "Gör ett stort kort som är bra strukturerat. Som innehåller allt"; several cards before), and one Spara företag at its foot to the left.
 */
function CompanyForm({ company, superadmin, busy, onSave }: { company: Company; superadmin: boolean; busy: boolean; onSave: (values: CompanySave) => Promise<void> }) {
  const { features, name: instanceName } = useInstance();
  const [saved] = useState(() => companyValues(company));
  const [value, setValue] = useState(saved);
  // The place fields keep their own typed coordinates: a new key draws them afresh when the changes are undone.
  const [placeKey, setPlaceKey] = useState(0);
  const [placeError, setPlaceError] = useState(false);
  const [confirm, confirmElement] = useConfirm();
  const { name, isActive, storageMode, profile } = value;
  const set = (patch: Partial<CompanySave>) => setValue((current) => ({ ...current, ...patch }));
  const setProfile = (patch: Partial<CompanySave["profile"]>) => setValue((current) => ({ ...current, profile: { ...current.profile, ...patch } }));
  const changed = JSON.stringify(value) !== JSON.stringify(saved);
  useUnsavedGuard(changed || placeError, confirm);
  const details = (groups: readonly CompanyDetailsGroup[], testId?: string, more?: ReactNode) => <CompanyDetailsFields idPrefix="tenant" typeAsField className={FORM_SECTION_GRID} groups={groups} testId={testId} value={{ ...profile, name }} billingEmail={features.billing}
    onChange={(next) => set({ name: next.name, profile: { ...profile, companyType: next.companyType, organizationNumber: next.organizationNumber, vatNumber: next.vatNumber, fSkatt: next.fSkatt, address: next.address, postalCode: next.postalCode, city: next.city, contactName: next.contactName, email: next.email, phone: next.phone, billingEmail: next.billingEmail, registeredOffice: next.registeredOffice, bankgiro: next.bankgiro, plusgiro: next.plusgiro } })}>{more}</CompanyDetailsFields>;
  return <form className="space-y-[var(--section-gap)]" data-testid="company-form" onSubmit={(event) => { event.preventDefault(); if (!placeError) void onSave(value); }}>
    {confirmElement}
    {/* The shared fields (2026-11-04): the same as Skapa konto, Kom igång and the product administration's company page. */}
    <Panel icon={Building2} title="Företagsuppgifter" description="Uppgifterna skrivs på offerter, fakturor och rapporter."><FormSections>
      <FormSection title="Företag" description="Hämta namn och adress med organisationsnumret.">{details(["company"])}</FormSection>
      <FormSection title="Postadress" description="Dit brev och fakturor skickas.">{details(["address"], "tenant-address-fields")}</FormSection>
      <FormSection title="Kontakt" description="Vem ni når och hur.">{details(["contact"], "tenant-contact", <>
        <Field id="tenant-installerEmail" label="Installatörens e-post" type="email" value={profile.installerEmail} onChange={(installerEmail) => setProfile({ installerEmail })} />
        <Field id="tenant-website" label="Webbadress" type="url" value={profile.website} onChange={(website) => setProfile({ website })} />
      </>)}</FormSection>
      <FormSection title="Betalning och skatt" description="Står på offerter och fakturor.">
        {details(["documents"], "tenant-payment")}
        <CompanyGapsNote gaps={companyDocumentGaps(profile)} testId="tenant-gaps" />
      </FormSection>
      <CompanyPlaceFields key={placeKey} value={profile.place} onChange={(place) => setProfile({ place })} name={name} onErrorChange={setPlaceError} />
      <FormSection title="Interna anteckningar" description="Syns bara för er.">
        <textarea id="tenant-notes" aria-label="Interna anteckningar" className="form-textarea max-w-[42rem]" value={profile.notes} onChange={(event) => setProfile({ notes: event.target.value })} />
      </FormSection>
      <FormSection title="Lagring" description="Var kunder, kontroller och bilder sparas.">
        <div>
          <Field id="tenant-storage-mode" className="max-w-[20rem]" label="Lagring av kunder, kontroller och bilder" options={["LOCAL", "HINTEK_CLOUD"]}
            optionLabels={{ LOCAL: "Lokalt på kundens dator", HINTEK_CLOUD: "serverlagring" }} value={storageMode}
            onChange={(next) => set({ storageMode: next as Company["storageMode"] })} disabled={!superadmin} />
          <p className="mt-2 max-w-[42rem] text-xs leading-5 text-muted-foreground">
            {storageMode === "LOCAL"
              ? "Arbetsdata stannar i vald lokal mapp. Ingen central autosparning, backup eller synkning ingår."
              : features.billing
                ? "Arbetsdata lagras på servern med autosparning, backup, återställning och åtkomst från flera datorer. DPA ska godkännas innan kommersiell användning."
                : `Arbetsdata lagras på servern för ${instanceName}, med åtkomst från flera datorer. Backup och återställning sköter den som driver installationen.`}
          </p>
        </div>
        {superadmin ? <CheckboxRow checked={isActive} onCheckedChange={(next) => set({ isActive: next === true })} label="Aktivt företag" /> : null}
      </FormSection>
      {/* The settings' order: Spara first, to the left; at the foot of the card, since it saves everything in it. */}
      <div className="flex flex-wrap gap-2 pb-1 pt-6">
        <Button type="submit" busy={busy} disabled={placeError || !changed} data-testid="company-save"><Save />Spara företag</Button>
        {changed || placeError ? <Button type="button" variant="outline" disabled={busy} onClick={() => { setValue(saved); setPlaceError(false); setPlaceKey((key) => key + 1); }}><Undo2 />Ångra ändringarna</Button> : null}
      </div>
    </FormSections></Panel>
  </form>;
}

/**
 * Företag (2026-10-07; every part a row of the settings menu since 2026-12-14): the company's details, its own places, the
 * agreements and whatever the caller adds below (logo and document profile, the subscription, Historik och lagring, Ställ in
 * Workflow). No card leads to another page. Användare is a page of its own (features/kfid/administration-users.tsx).
 */
export function Administration({ notify, places = true, children }: {
  notify: (text: string, error?: boolean) => void;
  /** The company's own places: Cloud, not the demo. */
  places?: boolean;
  children?: ReactNode;
}) {
  const openPart = useSettingsOpenPart();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // The form starts again from what was saved.
  const [savedCount, setSavedCount] = useState(0);
  const load = useCallback(async () => {
    try {
      setData(await api<Data>("/api/administration"));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useLoadEffect(load);
  async function perform(input: unknown, message: string) {
    setBusy(true);
    try {
      await api("/api/administration", { method: "POST", body: JSON.stringify(input) });
      notify(message);
      await load();
      return true;
    } catch (e) {
      notify((e as Error).message, true);
      return false;
    } finally {
      setBusy(false);
    }
  }
  if (error)
    return (
      <Panel title="Företagsadministration">
        <p role="alert">{error}</p>
        <Button className="mt-4" onClick={() => void load()}>
          Försök igen
        </Button>
      </Panel>
    );
  if (!data)
    return (
      <Panel icon={Building2} title="Hämtar företag…">
        <p className="page-description" role="status">
          Läser företagsuppgifter och medarbetare.
        </p>
      </Panel>
    );
  const company = data.organizations.find((row) => row.id === data.activeOrganizationId);
  const others = data.organizations.filter((row) => row.id !== data.activeOrganizationId && row.isActive);
  return (
    <div className="space-y-6">
      <PageHeader title="Företag" description="Företagets uppgifter, platser, avtal, logotyp och abonnemang." />
      <SettingsPart id="details" wide><div className="space-y-6">
        {company ? <CompanyForm key={`${company.id}:${savedCount}`} company={company} superadmin={data.superadmin} busy={busy}
          onSave={async (values) => { if (await perform({ action: "company_save", organizationId: company.id, ...values }, "Företagsuppgifterna är sparade.")) setSavedCount((count) => count + 1); }} />
          : <Empty title="Inga företag att administrera" description="Företagsadministratörer kan hantera sitt företag här." />}
        {/* Only for someone in more than one company: the way to change which one Workflow shows. */}
        {others.length ? <Panel className="max-w-3xl" icon={Building2} title="Byt företag" description="Du arbetar i ett företag i taget.">
          <ul className="divide-y" data-testid="company-switch-list">{others.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span className="min-w-0"><span className="block truncate text-sm font-medium" title={row.name}>{row.name}</span><span className="block text-xs text-muted-foreground">{row.profile.organizationNumber || "Org.nr saknas"}</span></span>
            <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
              // Nothing read for this company is kept while the other one opens (stabil sidladdning steg 7).
              sealWorkspaceCache();
              if (await perform({ action: "switch", organizationId: row.id }, "Arbetsytan byts."))
                // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Reset all tenant-scoped client state when switching companies.
                window.location.assign("/?view=stats");
            }}>Byt till företaget</Button>
          </li>)}</ul>
        </Panel> : null}
      </div></SettingsPart>
      {places && company?.storageMode !== "LOCAL" ? <SettingsPart id="places" wide><OwnCompanyPlaces open={openPart === "places"} /></SettingsPart> : null}
      <SettingsPart id="legal"><LegalPanel notify={notify} folds={false} /></SettingsPart>
      {children}
    </div>
  );
}
