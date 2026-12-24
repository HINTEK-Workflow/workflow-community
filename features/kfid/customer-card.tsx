"use client";

import { mapSearchHref, type Destination } from "@/lib/workflow/contact-links";
import { ReturnButton, useReturnTo, useSubPageHref } from "./use-return-to";
import { PageActionsSlotProvider, PageHeader, usePageTrail } from "@/components/page-shell";
import { CardColumns } from "@/components/card-columns";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Archive, ArchiveRestore, MapPin, Pencil, Plus, Trash2, Contact, ClipboardList, Files, FileText, FolderKanban, LayoutDashboard, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { api } from "./api";
import { Empty, Panel, RowsSkeleton, SkeletonText } from "./ui";
import { ListSplit } from "@/components/list-split";
import { useWorkOrderMoves } from "@/features/workflow/work-board";
import { LatestList, LatestRow } from "./customer-latest";
import { CustomerWorkList, customerWorkKind } from "./customer-work";
import type { WorkflowProject } from "./workflow-projects";
import type { TaskListSource } from "@/features/workflow/work-list-items";
import { InPageTabs } from "@/features/workflow/in-page-tabs";
import { CUSTOMER_TAB_LABEL, customerTabAddress, customerTabOf, customerTabsFor, fromCustomerHref, type CustomerTab } from "@/lib/workflow/customer-tabs";
import { usePageParts } from "@/lib/workflow/use-page-parts";
import { PlaceBrowser, PlaceBrowserSkeleton, type PlaceDetailData } from "@/features/workflow/place-browser";
import { rememberedCustomerName } from "./customer-register-layout";
import { useConfirm } from "./confirm";
import { announce } from "@/lib/workflow/toast";
import type { CustomerItem } from "./types";
import { placeName, placePath, type CustomerFacilityInput, type FacilityItem } from "@/lib/workflow/customer-facility";
import { PlaceMap, useMapStatus } from "@/features/workflow/map-view";
import type { ProjectStatus } from "@/lib/workflow/project-status";
import { indicatorBadge, statusTone } from "@/features/workflow/indicator-tone";
import { ListEmpty, ListGroup, ListRow, ListSkeleton, NativePage, NativePickerRow, NativeScreen, useNativeScreen, useNativeTopBar } from "@/components/native";
import { CUSTOMER_SCREEN_TITLE, parseCustomerScreen } from "@/lib/workflow/native-mode";
import { ContactActions } from "@/components/contact-actions";
import { NativeCustomerMenu } from "@/features/workflow/native-customer";
import { CustomerInlineEdit } from "./customer-register-forms";
import type { ReadCustomer, SaveCustomer } from "./customer-form-dialog";
import { CustomerQuotes, newQuoteHref, type CustomerQuotesSummary } from "@/features/quotes/customer-quotes";
import { useModules } from "@/features/workflow/use-modules";
import { CUSTOMER_TYPE_LABELS, customerTypeOf } from "@/lib/kfid/customer-schema";
import { isOwnCompany, OWN_COMPANY_PLACES_TITLE } from "@/lib/workflow/own-company";
import { customerContact, customerTitle } from "@/lib/kfid/customer-name";
import { JobCustomerCard } from "./job-customer-card";
import { DocumentsSection } from "@/features/documents/documents-panel";
import { changeArchive, invoiceCountsOf, type ArchiveAction } from "./customer-removal";
import { customerRemovalWarning } from "@/lib/kfid/bulk-selection";
import type { JobCustomerCardData } from "@/lib/kfid/job-access";
import { listDate } from "@/features/workflow/work-list-items";


export type CustomerCardKind = "all" | "WORK_ORDER" | "RISK_ASSESSMENT" | "FORM";
export type CustomerCardFacility = FacilityItem & { version?: number; links: number; /** Open work orders at the place; null when the member may not read work orders. */ openWorkOrders?: number | null };
export type CustomerCardTask = { id: string; kind: string; title: string; status: string; progress: number; updatedAt: string; facilityId: string | null; projectName: string };
export type CustomerCardData = {
  customer: Omit<CustomerItem, "facilities">;
  facilities: CustomerCardFacility[];
  projects: { id: string; name: string; startDate: string; dueDate: string; facilityId: string | null; status: ProjectStatus }[];
  /** All the customer's projects (the card reads the latest ones), and its documents – null without the right: the tabs' figures (2026-12-21). */
  projectTotal?: number;
  documentTotal?: number | null;
  canReadProjects: boolean;
  /** False for a member without Kunder: Anteckningar, Särskilda krav and the customer number are withheld, so not drawn (2026-10-24). */
  registerNotes?: boolean;
  /** Kundkortets offerter (2026-10-10): null or absent without the right to read quotes, and always in Local. */
  quotes?: CustomerQuotesSummary | null;
  tasks: { items: CustomerCardTask[]; total: number; page: number; pages: number; counts: Record<CustomerCardKind, number> };
  canManageFacilities: boolean;
  /** Underhåll (2026-10-06, B1): the company uses the maintenance module. */
  maintenance?: boolean;
};
/** Local reads the open .hwf file and writes through the same pure store functions; Cloud uses /api/customer-card. */
export type CustomerCardAdapter = {
  load: (kind: CustomerCardKind, page: number) => Promise<CustomerCardData>;
  saveFacility: (input: { id?: string; version?: number; facility: CustomerFacilityInput }) => Promise<void>;
  setFacilityActive: (id: string, isActive: boolean) => Promise<void>;
  /** Ta bort (2026-10-14): only a place nothing points to; the store refuses the others. */
  deleteFacility: (id: string) => Promise<void>;
  /** Local: what the lists on Uppgifter and Projekt show; Cloud reads them a page at a time (2026-12-21). */
  lists?: { tasks: readonly TaskListSource[]; projects: readonly WorkflowProject[] };
};

// The heavy lists come with the tab that shows them (2026-12-21): the project page's and the quotes' code is not read for Översikt.
const listLoading = () => <ListTabSkeleton />;
const CustomerProjects = dynamic(() => import("./customer-projects").then((module) => module.CustomerProjects), { loading: listLoading });
const QuotesList = dynamic(() => import("@/features/quotes/quotes-list").then((module) => module.QuotesList), { loading: listLoading });
const DocumentsPage = dynamic(() => import("@/features/documents/documents-page").then((module) => module.DocumentsPage), { loading: listLoading });
// What a press on Översikt shows beside it: the lists' own panes, read when something is first opened.
const CustomerLatestPane = dynamic(() => import("./customer-latest-pane").then((module) => module.CustomerLatestPane), { loading: () => null });

/** Kontaktuppgifter's labels, in the order the card shows them (the page on its way draws the same). */
const CONTACT_LABELS = ["Kundtyp", "Kontaktperson", "Företag", "Adress", "E-post", "Telefon", "Mobil", "Kundnummer i bokföringen", "Anteckningar", "Särskilda krav"] as const;
/** Översikt shows this many of the latest jobs, projects and quotes; the tabs have the whole lists. */
const PREVIEW = 3;
const TAB_ICON: Record<CustomerTab, LucideIcon> = { oversikt: LayoutDashboard, uppgifter: ClipboardList, projekt: FolderKanban, offerter: FileText, dokument: Files, anlaggningar: MapPin };
const kindLabels: Record<CustomerCardKind, string> = { all: "Alla", WORK_ORDER: "Arbetsorder", RISK_ASSESSMENT: "Riskbedömningar", FORM: "Formulär" };
const typeLabel = (kind: string) => kind === "WORK_ORDER" ? "Arbetsorder" : kind === "RISK_ASSESSMENT" ? "Riskbedömning" : "Formulär";
const statusLabel = (status: string) => ({ PLANNED: "Planerad", IN_PROGRESS: "Pågår", PAUSED: "Pausad", NEEDS_ACTION: "Behöver åtgärdas", COMPLETED: "Färdigställd", CANCELLED: "Utgått", DRAFT: "Utkast" } as Record<string, string>)[status] ?? status;
// fromCustomer (N14, 2026-11-01): the trail and the marked menu button lead back here, not through the job's project or the kind's own list.
const taskHref = (task: CustomerCardTask, customerId: string | null) => fromCustomerHref(`/?view=workflow_task&taskId=${encodeURIComponent(task.id)}&taskType=${task.kind}`, customerId);
const projectHref = (id: string, customerId: string) => fromCustomerHref(`/?view=project&projectId=${encodeURIComponent(id)}`, customerId);

function cloudAdapter(customerId: string): CustomerCardAdapter {
  return {
    load: (kind, page) => api<CustomerCardData>(`/api/customer-card?${new URLSearchParams({ id: customerId, kind, page: String(page) })}`),
    saveFacility: async (input) => { await api("/api/customer-card", { method: "POST", body: JSON.stringify({ action: "facility_save", customerId, ...input }) }); },
    setFacilityActive: async (id, isActive) => { await api("/api/customer-card", { method: "POST", body: JSON.stringify({ action: "facility_status", id, isActive }) }); },
    deleteFacility: async (id) => { await api("/api/customer-card", { method: "POST", body: JSON.stringify({ action: "facility_delete", id }) }); },
  };
}

/** The same list of parts as long as the rights are the same, so the row of tabs is not measured again at every drawing. */
const useOfferedTabs = (own: boolean, projects: boolean, quotes: boolean, documents: boolean) => useMemo(() => customerTabsFor({ own, projects, quotes, documents }), [own, projects, quotes, documents]);

/**
 * The customer card (2026-09-26, decision 12B/D10 B): the customer is the hub for its projects, all its tasks,
 * its facilities (decision 11) and its contact details. In parts since 0.99.27 (2026-12-21):
 * the page has the tabs of the heading's band (lib/workflow/customer-tabs.ts): Översikt with the contact details and the
 * latest of each kind, and Uppgifter, Projekt, Offerter, Dokument and Anläggningar with the whole lists.
 */
export function CustomerCard({ customerId, personId = "", local, onEdit, canEdit = true, canCreateProject = false, canCreateWorkOrder = false, canDelete = false, customerEditor, onCustomerSaved, onDeleteCustomer: onDeleteProp, onName, embedded = false }: { customerId: string; /** Whose choices the lists remember (Rader | Kort and the sort, per person and device). */ personId?: string; local?: CustomerCardAdapter;
  /** Level 1's way to the customer's form screen; display 2 and 3 fold the form out on the card (plan 1Q, 2026-10-11). */
  onEdit?: (customer: CustomerItem) => void;
  /** How the folded-out form reads and saves the customer; the customer register's API by default (Local brings its own). */
  customerEditor?: { read: ReadCustomer; save: SaveCustomer; idPrefix?: string; submitLabel?: string; message?: string };
  /** The customers permission (2026-10-02): without it, the card is read-only even where onEdit is given. */
  canEdit?: boolean;
  /** Nytt projekt from the card (plan 1A, 2026-10-11): shown with the right to create projects; the server decides again. */
  canCreateProject?: boolean;
  /** Ny arbetsorder from the customer's page (2026-12-23): shown with the right to create work orders; the server decides again. */
  canCreateWorkOrder?: boolean;
  /** The customer was saved from the folded-out form: the register beside the card reads its list again. */
  onCustomerSaved?: () => void;
  /** Ta bort kund in the Kontaktuppgifter header (the register asks first); absent when the person may not remove customers. */
  onDeleteCustomer?: () => void;
  /** Cloud's own page (2026-10-14): the card moves the customer to the papperskorg itself, after asking (admins only). */
  canDelete?: boolean;
  /** The customer's name once it is read, for the register's "Byt kund" bar on a narrow screen. */
  onName?: (name: string) => void;
  /** Drawn as a part of another page (Företag › Platser): without a page heading of its own. */
  embedded?: boolean }) {
  // Samband (2026-10-26): opened from a job's place or from Företaget, the card leads back there ("Tillbaka till …").
  const way = useReturnTo();
  const subPage = useSubPageHref();
  const [adapter] = useState(() => local ?? cloudAdapter(customerId));
  const [data, setData] = useState<CustomerCardData | null>(null);
  const [tasks, setTasks] = useState<CustomerCardTask[]>([]);
  // The register's counts link straight to a tab and task type (F15, 2026-09-29): ?tab=uppgifter&kind=WORK_ORDER.
  const params = useSearchParams();
  // Ett kundkort på nivå 1 (2026-10-09): a menu of rows; each tab's panel is a screen of its own (`&step=`).
  const { native, step } = useNativeScreen();
  const screen = parseCustomerScreen(step);
  // The Platser screen's bar belongs to the places' folder view (its own title, back and Avbryt/Spara, 2026-10-14).
  useNativeTopBar(native && screen && screen !== "platser" ? { title: CUSTOMER_SCREEN_TITLE[screen] } : null);
  const [kind, setKind] = useState<CustomerCardKind>(() => (["WORK_ORDER", "RISK_ASSESSMENT", "FORM"].includes(params.get("kind") ?? "") ? params.get("kind") as CustomerCardKind : "all"));
  // Only the phone's screen Jobb chooses a kind here; the page's Översikt shows the latest of every kind (the tab has its own filter).
  const cardKind = native ? kind : "all";

  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Redigera kund folds the form out on the card (`&edit=1` in the address opens it at once).
  const wantsEdit = params.get("edit") === "1";
  const [editingCustomer, setEditingCustomer] = useState(wantsEdit);
  // Redigera kund: Avbryt and Spara kund stand in the page header, top right, while the form is open (2026-10-26).
  const [editActions, setEditActions] = useState<HTMLElement | null>(null);
  const [confirmDelete, confirmDeleteElement] = useConfirm();
  const router = useRouter();
  // Ta bort kund on Cloud's own page: to the papperskorg (it can be restored there), then back to the register.
  // Ärende #37: a customer with invoices is warned about with the number, and Arkivera is offered instead.
  const onDeleteCustomer = onDeleteProp ?? (canDelete && !local ? () => void (async () => {
    const warning = customerRemovalWarning("delete", await invoiceCountsOf([customerId]), [customerId]);
    const answer = warning
      ? await confirmDelete({ title: warning.title, message: warning.message, confirmLabel: "Flytta till papperskorgen", tone: "danger", alternative: { label: "Arkivera i stället" } })
      : await confirmDelete({ title: "Flytta kunden till papperskorgen?", message: "Du kan återställa kunden från papperskorgen senare.", confirmLabel: "Flytta till papperskorgen", tone: "danger" });
    if (!answer) return;
    try {
      if (answer === "alternative") {
        await changeArchive("archive", [customerId]);
        announce("Kunden är arkiverad. Du hittar den under Arkiverade.");
      } else {
        await api("/api/records", { method: "POST", body: JSON.stringify({ kind: "customers", action: "delete", ids: [customerId] }) });
        announce("Kunden ligger i papperskorgen.");
      }
      router.replace("/?view=customers");
    } catch (cause) { announce((cause as Error).message, true); }
  })() : undefined);
  // Arkivera kund and Ta tillbaka (ärende #37): the customer keeps everything; it only leaves or returns to the list.
  const onArchiveCustomer = canDelete && !local && !onDeleteProp ? (action: ArchiveAction) => void (async () => {
    if (action === "archive" && !(await confirmDelete({ title: "Arkivera kunden?", message: "Kunden försvinner ur kundlistan och när du väljer kund, men fakturor, offerter, projekt och platser finns kvar. Du kan ta tillbaka kunden under Arkiverade.", confirmLabel: "Arkivera kund" }))) return;
    try {
      await changeArchive(action, [customerId]);
      announce(action === "archive" ? "Kunden är arkiverad. Du hittar den under Arkiverade." : "Kunden är tillbaka i kundlistan.");
      if (action === "archive") router.replace("/?view=customers"); else await load(cardKind);
    } catch (cause) { announce((cause as Error).message, true); }
  })() : undefined;
  const [seenEdit, setSeenEdit] = useState(wantsEdit);
  if (wantsEdit !== seenEdit) { setSeenEdit(wantsEdit); if (wantsEdit) setEditingCustomer(true); }
  const closeEditing = () => {
    setEditingCustomer(false);
    // The address asked for it once; Avbryt and Spara then do not meet `edit=1` again.
    if (new URL(window.location.href).searchParams.has("edit")) {
      const url = new URL(window.location.href);
      url.searchParams.delete("edit");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
    }
  };
  // Ny adress above the list of places (2026-10-14): the form stands first in the list.
  const [newAddress, setNewAddress] = useState(false);
  // Anläggningar som träd (2026-10-15): the open address or object is in the address (`&place=`), so a QR label, a link and
  // Bakåt from a job open the customer at that place. On display 2–3 the place opens beside the tree (2026-10-15 kväll), so opening a place
  // replaces the entry (Bakåt leaves the customer as before); on level 1 a place is a screen of its own and is pushed.
  const openPlace = params.get("place");
  const navigatePlace = (id: string | null) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("place", id); else url.searchParams.delete("place");
    url.searchParams.delete("scan");
    if (native) router.push(`${url.pathname}${url.search}`, { scroll: false });
    // The tab stands in the address too, so closing a place that a link opened stays on Anläggningar.
    else router.replace(customerTabAddress(url.search, "anlaggningar", offered), { scroll: false });
  };
  const startNewAddress = () => setNewAddress(true);
  const mapStatus = useMapStatus();
  const [showMap, setShowMap] = useState(false);
  const mapBox = useRef<HTMLDivElement | null>(null);
  // "Visa på karta" on a folded-out place (2026-10-07): opens the map and centres it on that place.
  const [focus, setFocus] = useState<{ latitude: number; longitude: number; nonce: number } | null>(null);
  const showOnMap = (place: Destination) => {
    // An address without a position has no point on the company's map: its text opens in the map service, as Navigera (UT7, 2026-11-01).
    if (place.latitude == null || place.longitude == null) {
      const search = mapSearchHref(place);
      if (search) window.open(search, "_blank", "noopener");
      return;
    }
    setShowMap(true);
    setFocus((current) => ({ latitude: place.latitude!, longitude: place.longitude!, nonce: (current?.nonce ?? 0) + 1 }));
    requestAnimationFrame(() => mapBox.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  };
  // The customer's name in the breadcrumbs (Översikt › Register och verktyg › Kundregister › name).
  // No step of its own for the folded-out form: Redigera kund happens on the card (plan 1R).
  // The name the register's row showed is used until the card is read, so the trail does not change length under the eye.
  const moduleIsOn = useModules();
  usePageTrail({ customer: (data ? customerTitle(data.customer) : undefined) ?? rememberedCustomerName(customerId), ...(isOwnCompany(data?.customer) ? { ownCompany: true } : {}) }, { customerId, edit: null });
  // Undersidorna (2026-12-21): which parts this person has, and the one the address asks for. Until the card is read the rights
  // are taken from where it is shown, so the tabs of the page on its way are the page's own in the ordinary case.
  const own = data ? isOwnCompany(data.customer) : embedded;
  const quotesOn = !local && moduleIsOn("quotes");
  const mayQuotes = data ? Boolean(data.quotes) && quotesOn : quotesOn;
  const mayProjects = data ? data.canReadProjects : true;
  const mayDocuments = !local && (data ? data.registerNotes !== false : true);
  const offered = useOfferedTabs(own, mayProjects, mayQuotes, mayDocuments);
  const part = customerTabOf(params, offered);
  const { panel, round, select, isOpened } = usePageParts<CustomerTab>({ current: part, hrefOf: useCallback((tab: CustomerTab) => customerTabAddress(window.location.search, tab, offered), [offered]) });
  // Redigera from another part opens Översikt first, where the form is; leaving Översikt closes the form (after its own question).
  const [editAfter, setEditAfter] = useState(false);
  if (editAfter && part === "oversikt") { setEditAfter(false); setEditingCustomer(true); }
  if (editingCustomer && !native && part !== "oversikt") setEditingCustomer(false);
  const startEditing = () => { if (part === "oversikt") setEditingCustomer(true); else void select("oversikt").then((open) => { if (open) setEditAfter(true); }); };
  const tabs = useMemo(() => {
    const figure: Record<CustomerTab, number | null> = { oversikt: null, uppgifter: data?.tasks?.counts.all ?? null, projekt: data ? data.projectTotal ?? data.projects?.length ?? null : null,
      offerter: data?.quotes?.total ?? null, dokument: data?.documentTotal ?? null, anlaggningar: data?.facilities?.length ?? null };
    return offered.map((key) => ({ key, label: CUSTOMER_TAB_LABEL[key], icon: TAB_ICON[key], ...(key === "oversikt" ? {} : { count: figure[key] }) }));
  }, [offered, data]);
  const tabRow = <InPageTabs label="Kundens delar" tabs={tabs} current={part} onSelect={(tab) => void select(tab)} idBase="customer" testId="customer-tabs" tabTestId={(tab) => `customer-tab-${tab}`} />;
  const load = useCallback(async (nextKind: CustomerCardKind, page = 1) => {
    setBusy(true);
    try {
      const result = await (local ?? adapter).load(nextKind, page);
      setData(result);
      // The limited card of someone with a job at the customer (beslut 10) holds no task list.
      if (!("limited" in result)) setTasks((current) => page === 1 ? result.tasks.items : [...current, ...result.tasks.items]);
      setError("");
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }, [adapter, local]);
  // Started one microtask later, as useLoadEffect does, so the busy flag is not set inside the effect body.
  useEffect(() => { queueMicrotask(() => void load(cardKind)); }, [cardKind, load]);
  // A work order's status can be changed in the pane beside the cards, as beside the lists: the cards and the figures are read again.
  const [moved, setMoved] = useState(0);
  const reread = useCallback(() => void load(cardKind), [load, cardKind]);
  const moves = useWorkOrderMoves({ onChanged: useCallback(() => { setMoved((value) => value + 1); reread(); }, [reread]) });
  const loadedName = data?.customer.name;
  const nameRef = useRef(onName);
  useEffect(() => { nameRef.current = onName; });
  useEffect(() => { if (loadedName) nameRef.current?.(loadedName); }, [loadedName]);

  if (error && !data) return <Panel title="Kundkortet kunde inte hämtas"><p role="alert" className="text-sm text-destructive">{error}</p></Panel>;
  if (!data) return <CustomerCardSkeleton native={native} name={rememberedCustomerName(customerId)} placeOpen={Boolean(openPlace)} quotes={quotesOn} part={part} tabRow={tabRow} embedded={embedded} />;
  // Kunden via jobbet (beslut 10, 2026-11-01): without the right Kunder the server sends only the limited card.
  if ("limited" in data) return <JobCustomerCard data={data as unknown as JobCustomerCardData} />;
  const { customer } = data;
  // Eget företag (2026-10-24: "Bygg likadant"): the company's own places on the very same page – the tree, the action
  // card and the information card – without the customer's contact details, projects and quotes; changed by those who may
  // edit the company (the server decides). It is reached under Företaget and is no customer to edit or remove.
  const placeEdit = own ? data.canManageFacilities === true : canEdit;
  // Företagets moduler (0.39.0): the customer's quotes go from the card while Offerter is off; they are read under Offerter by a direct link.
  const quotes = !own && mayQuotes ? data.quotes ?? null : null;
  // Dokument (0.87.0): the customer's files on Workflow's server, for whoever reads the customer register (not the company's own places).
  const documents = !own && mayDocuments;
  // Lists show the whole way below the customer (2026-10-04): "Torslandaverken › Måleriet › Elcentral E12".
  const facilityName = (id: string | null) => id && data.facilities.some((facility) => facility.id === id) ? placePath(data.facilities, id) : undefined;
  // The places' changes go through the card's store and read the card again; an error is shown in the list.
  const places = {
    save: async (input: { id?: string; version?: number; facility: CustomerFacilityInput }) => { await (local ?? adapter).saveFacility(input); await load(cardKind); announce("Plats sparad."); },
    status: async (place: CustomerCardFacility, isActive: boolean) => { await (local ?? adapter).setFacilityActive(place.id, isActive); await load(cardKind); },
    remove: async (place: CustomerCardFacility) => { await (local ?? adapter).deleteFacility(place.id); await load(cardKind); announce(`${placeName(place)} är borttagen.`); },
  };
  const placeList = (footer?: ReactNode, desk?: { map: { shown: boolean; onToggle: () => void } | null; above: ReactNode }) => <PlaceBrowser places={data.facilities} footer={footer} map={desk?.map} above={desk?.above}
    onNewAddress={placeEdit && !customer.deletedAt ? startNewAddress : undefined} current={openPlace && data.facilities.some((place) => place.id === openPlace) ? openPlace : null} onNavigate={navigatePlace} scanned={params.get("scan") === "1"} creating={newAddress} onCreatingDone={() => setNewAddress(false)} testId="customer-facilities"
    canEdit={placeEdit && !customer.deletedAt} canManage={data.canManageFacilities && !customer.deletedAt} maintenance={data.maintenance === true}
    onSave={places.save} onStatus={places.status} onDelete={places.remove}
    documents={documents ? (place) => <DocumentsSection key={place.id} variant={native ? "native" : "inline"} customerId={customer.id} placeId={place.id} readOnly={Boolean(customer.deletedAt)} /> : undefined}
    loadDetail={local ? undefined : (id, page) => api<PlaceDetailData>(`/api/places?id=${encodeURIComponent(id)}&page=${page}`)}
    onShowOnMap={mapStatus ? showOnMap : undefined} />;
  // No QR label at a place: QR labels are printed from the round they belong to (2026-10-22).
  const address = [customer.address, [customer.postalCode, customer.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  // Kundtyp (QA 2026-10-10: not shown on the card): Företag or Privatperson, read the way the customer form saves it.
  const customerTypeLabel = CUSTOMER_TYPE_LABELS[customerTypeOf(customer.customerType)];
  const projectCount = data.projectTotal ?? data.projects.length;
  // What each part shows, drawn when the part is first opened.
  const parts: Record<CustomerTab, () => ReactNode> = {
    oversikt: () => <>
      {/* Everything on Översikt opens the same way (2026-12-21): a press shows the job, the project or the quote beside the cards,
          and Öppna its page; without room for the pane the press opens the page. */}
      <ListSplit list="customer_latest" onDemand enabled={!local && !native} listAway={part !== "oversikt"} personId={personId} testId="customer-latest"
        pane={(open) => <CustomerLatestPane open={open} customerId={customer.id} control={moves.control} refreshKey={moved} />}><div className="space-y-6">
      <CardColumns from="narrow-pane" testId="customer-sections"
        left={<><div id="customer-section-contact" data-section="contact"><Panel icon={Contact} title="Kontaktuppgifter" description="Kontaktpersoner, adress, kundnummer, anteckningar och särskilda krav.">
          {editingCustomer && onEdit && canEdit && !customer.deletedAt
            ? <PageActionsSlotProvider slot={editActions}><CustomerInlineEdit customerId={customer.id} read={customerEditor?.read} save={customerEditor?.save} idPrefix={customerEditor?.idPrefix ?? "customer"} submitLabel={customerEditor?.submitLabel} message={customerEditor?.message} onClose={closeEditing} onSaved={() => { void load(cardKind); onCustomerSaved?.(); }} /></PageActionsSlotProvider>
            : <dl data-testid="customer-contact" className="grid gap-3 text-sm sm:grid-cols-2">
              {([["Kundtyp", customerTypeLabel], ["Kontaktperson", customer.name], ["Företag", customer.company], ["Adress", address], ["E-post", customer.email], ["Telefon", customer.phone], ["Mobil", customer.mobile], ["Kundnummer i bokföringen", customer.accountingCustomerNumber], ["Anteckningar", customer.notes]] as const).filter(([label]) => data.registerNotes !== false || (label !== "Kundnummer i bokföringen" && label !== "Anteckningar")).map(([label, value]) => <div key={label} className={label === "Anteckningar" ? "sm:col-span-2" : undefined}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 whitespace-pre-wrap break-words">{value ? label === "E-post" ? <a className="hover:text-primary" href={`mailto:${value}`}>{value}</a> : label === "Telefon" || label === "Mobil" ? <a className="hover:text-primary" href={`tel:${value}`}>{value}</a> : value : "–"}</dd></div>)}
              {data.registerNotes === false ? null : <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">Särskilda krav</dt><dd data-testid="customer-special-requirements" className="mt-0.5 whitespace-pre-wrap break-words">{customer.specialRequirements?.trim() || "–"}</dd></div>}
            </dl>}
        </Panel></div>
        {quotes ? <div data-section="quotes"><CustomerQuotes customerId={customer.id} summary={{ ...quotes, canCreate: false }} limit={PREVIEW} onShowAll={() => void select("offerter")} /></div> : null}</>}
        // The cards are history to open; Ny arbetsorder and Ny offert stand in the page's heading (2026-12-23).
        right={<>
          <div data-section="tasks"><Panel icon={ClipboardList} area="work-order" title="Uppgifter" description="De senast ändrade uppgifterna.">
            {tasks.length ? <LatestList testId="customer-tasks">{tasks.slice(0, PREVIEW).map((task) => <LatestRow key={`${task.kind}-${task.id}`} href={taskHref(task, data.customer.id)} title={task.title || "Utan rubrik"}
              detail={[typeLabel(task.kind), task.projectName || "Utan projekt", facilityName(task.facilityId)].filter(Boolean).join(" · ")}>
              <span className="flex items-center gap-2"><span className="text-xs font-semibold tabular-nums">{task.progress}%</span><Badge variant="outline" className={indicatorBadge(task.status === "NEEDS_ACTION" ? "danger" : statusTone(task.status))}>{statusLabel(task.status)}</Badge></span>
            </LatestRow>)}</LatestList> : <Empty compact title="Inga uppgifter" description="Kunden har inga uppgifter ännu." />}
            <ShowAll total={data.tasks.counts.all} onOpen={() => void select("uppgifter")} testId="customer-tasks-all" />
          </Panel></div>
          {data.canReadProjects ? <div data-section="projects"><Panel icon={FolderKanban} area="project" title="Projekt" description="De senast ändrade projekten.">
            {data.projects.length ? <LatestList testId="customer-projects">{data.projects.slice(0, PREVIEW).map((project) => <LatestRow key={project.id} href={projectHref(project.id, data.customer.id)} title={project.name}
              detail={[project.startDate && project.dueDate ? `${listDate(project.startDate)} – ${listDate(project.dueDate)}` : project.dueDate ? `Slutdatum ${listDate(project.dueDate)}` : "", facilityName(project.facilityId)].filter(Boolean).join(" · ") || "Ingen tidsram"}>
              <Badge variant="outline" className={indicatorBadge(project.status.overdue ? "danger" : project.status.state === "IN_PROGRESS" ? "warning" : project.status.state === "READY_TO_CLOSE" || project.status.state === "CLOSED" ? "success" : "neutral")}>{project.status.label}</Badge>
            </LatestRow>)}</LatestList> : <Empty compact title="Inga projekt" description="Kunden har inga projekt ännu." />}
            <ShowAll total={projectCount} onOpen={() => void select("projekt")} testId="customer-projects-all" />
          </Panel></div> : null}
        </>} />
      {/* The plan's N18 (2026-11-01): at the foot of the part, not beside Redigera; the phone has it on its menu. */}
      {/* Arkivera kund (ärende #37) beside it: the way to put away a customer that has invoices, quotes or projects. */}
      {onDeleteCustomer && !customer.deletedAt && !editingCustomer ? <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
        {onArchiveCustomer && !customer.archivedAt ? <Button variant="ghost" onClick={() => onArchiveCustomer("archive")} data-testid="customer-archive"><Archive />Arkivera kund</Button> : null}
        <Button variant="ghost" className="text-destructive" onClick={onDeleteCustomer} data-testid="customer-delete"><Trash2 />Ta bort kund</Button>
      </div> : null}
      </div></ListSplit>
    </>,
    uppgifter: () => <CustomerWorkList customerId={customer.id} personId={personId} own={own} kind={customerWorkKind(params.get("kind"))} local={local?.lists?.tasks} away={part !== "uppgifter"} onChanged={reread} />,
    projekt: () => <CustomerProjects customerId={customer.id} personId={personId} local={local?.lists?.projects} away={part !== "projekt"} />,
    offerter: () => <QuotesList personId={personId} canEditHint={false} customerId={customer.id} away={part !== "offerter"} onChanged={reread} />,
    dokument: () => <DocumentsPage personId={personId} customer={{ id: customer.id, readOnly: Boolean(customer.deletedAt), away: part !== "dokument", onChanged: reread }} />,
    // Anläggningar (2026-10-15 night): two panels side by side – the tree and the open place – drawn by PlaceBrowser. Since
    // 2026-10-24 (the prototype) the heading stands across the page and every action – Ny adress, Nytt objekt, Redigera, Ta bort, the
    // map and Fäll ut/ihop alla – is in the compact action card above the two panels (no ⋯, and no QR labels: they belong to the
    // round, 2026-10-22); the map, when shown, lies over both panels.
    anlaggningar: () => <section id="customer-section-facilities" aria-labelledby="customer-facilities-heading" className="customer-facilities">
      <FacilitiesHeading own={own} />
      {(() => {
        // Kundens platser på karta (2026-10-04): the places with a position of their own.
        const map = mapStatus && showMap ? <div ref={mapBox}><PlaceMap status={mapStatus} label={`Karta över ${customerTitle(customer)}s platser`} focus={focus}
          points={data.facilities.filter((place) => place.latitude != null && place.longitude != null && place.isActive).map((place) => ({ id: place.id, latitude: place.latitude!, longitude: place.longitude!, label: placePath(data.facilities, place.id) }))} /></div> : null;
        // Hantera anläggningar (2026-10-24): Ny adress and the map are in the action card above the tree.
        const mapToggle = mapStatus && data.facilities.some((place) => place.latitude != null) ? { shown: showMap, onToggle: () => setShowMap((current) => !current) } : null;
        return placeList(undefined, { map: mapToggle, above: map });
      })()}
    </section>,
  };
  // Nytt projekt from the card comes back to the card (samband, 2026-10-26).
  const newProjectHref = canCreateProject && moduleIsOn("projects") && !customer.deletedAt ? subPage(`/?view=new_project&customerId=${encodeURIComponent(customer.id)}`) : null;
  // Ny arbetsorder och Ny offert på kundens sida (2026-12-23, ersätter 2026-10-14, 10-22 och 11-08): the customer is filled in,
  // and Bakåt leads back here. Not for the company's own places, nor for a customer that is archived or in the papperskorg.
  const active = !own && !customer.deletedAt && !customer.archivedAt;
  const newWorkOrderHref = canCreateWorkOrder && active ? subPage(`/?view=workflow_task&taskType=WORK_ORDER&customerId=${encodeURIComponent(customer.id)}`) : null;
  const newOfferHref = quotes?.canCreate && active ? subPage(newQuoteHref(customer.id)) : null;
  return <div className="space-y-6">
    {native && !screen ? <NativeCustomerMenu ownCompany={own} customer={{ ...customer, name: own ? OWN_COMPANY_PLACES_TITLE : customerTitle(customer), contactName: own ? "" : customerContact(customer), address, typeLabel: customerTypeLabel }} places={data.facilities.length} projects={data.canReadProjects && !own ? data.projects.length : null} tasks={data.tasks.counts.all} quotes={quotes ? quotes.total : null} documents={documents}
      onEdit={onEdit && canEdit && !own && !customer.deletedAt ? () => onEdit({ ...customer, facilities: data.facilities }) : null}
      onDelete={onDeleteCustomer && !own && !customer.deletedAt ? onDeleteCustomer : null}
      newProjectHref={newProjectHref} newWorkOrderHref={newWorkOrderHref} newQuoteHref={newOfferHref} /> : null}
    {/* The customer's own page (2026-10-14): the standard header in the normal page width, the sections under it.
        Registrets knappar (2026-10-22, punkt 5): Ring, Navigera and Redigera together in the header's
        actions, top right as on every other page (actions-top-right); while the form is open its Avbryt and Spara kund stand
        there instead. Ta bort kund stands at the foot of the page (the plan's N18, 2026-11-01): visible, but not with the same
        weight as Redigera. */}
    {confirmDeleteElement}{moves.element}
    {embedded ? null : <NativeScreen show={[]}><PageHeader title={own ? OWN_COMPANY_PLACES_TITLE : customerTitle(customer)} tabRow={tabRow} actionsSlotRef={editingCustomer ? setEditActions : undefined}
      actions={editingCustomer ? undefined : own ? (way ? <ReturnButton /> : undefined) : <>
        <ContactActions name={customerTitle(customer)} phone={customer.phone} mobile={customer.mobile} destination={{ address }} testId="customer-contact-actions" />
        {onEdit && canEdit && !customer.deletedAt ? <Button variant="outline" aria-expanded={false} onClick={startEditing} data-testid="customer-edit-button"><Pencil />Redigera</Button> : null}
        <ReturnButton />
        {newOfferHref ? <Button asChild variant="outline"><Link href={newOfferHref} data-testid="customer-new-quote"><Plus />Ny offert</Link></Button> : null}
        {newWorkOrderHref ? <Button asChild><Link href={newWorkOrderHref} data-testid="customer-new-work-order"><Plus />Ny arbetsorder</Link></Button> : null}
      </>}>
      {/* No row of facts for a customer (2026-12-21: "vad skall dessa länkar göra?"): the tabs say how much there is, Kontaktuppgifter the rest. */}
      {own ? <p className="mt-3 text-sm text-muted-foreground">{customer.name}</p> : null}
    </PageHeader></NativeScreen>}
    {customer.deletedAt && <div className="notice">Kunden ligger i papperskorgen. Återställ den i kundregistret för att lägga till arbete.</div>}
    {/* Arkiverad (ärende #37): said at the top, with the way back for whoever may do it. */}
    {customer.archivedAt && !customer.deletedAt ? <div className="notice flex flex-wrap items-center justify-between gap-3" data-testid="customer-archived-notice">
      <span>Kunden är arkiverad. Den visas inte i kundlistan eller när du väljer kund, men allt finns kvar.</span>
      {onArchiveCustomer ? <Button type="button" variant="outline" size="sm" onClick={() => onArchiveCustomer("unarchive")} data-testid="customer-unarchive"><ArchiveRestore />Ta tillbaka</Button> : null}
    </div> : null}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {/* Företag › Platser has the page's heading, so the tabs stand first in the part. */}
    {embedded && !native ? tabRow : null}
    {/* Särskilda krav (2026-10-07): in view above the tabs, since the work is done after them; changed by whoever may edit customers. */}
    {native && screen === "krav" ? <NativePage testId="native-customer-krav"><ListGroup footer="Kraven visas också i kundens projekt och uppgifter.">
      <ListRow type="risk" title={customer.specialRequirements?.trim() || "Inga särskilda krav. Lägg till dem under Redigera kund."} wrap testId="customer-special-requirements" />
      {onEdit && canEdit && !customer.deletedAt ? <ListRow type="neutral" icon={Pencil} title="Redigera kund" onClick={() => onEdit({ ...customer, facilities: data.facilities })} /> : null}
    </ListGroup></NativePage> : null}
    {/* Level 1 on a phone (2026-10-09): the card's screens as lists of rows, one thing per screen; no tables,
        no rows of small buttons. A place opens its own page, where it is changed. */}
    {native && screen && screen !== "krav" ? <NativePage testId={`native-customer-${screen}`}>
      {screen === "projekt" ? <ListGroup testId="customer-projects" alignPills>
        {!data.canReadProjects ? <ListEmpty>Du saknar behörighet att läsa projekt.</ListEmpty>
          : data.projects.length ? data.projects.map((project) => <ListRow key={project.id} type="project" title={project.name} twoLines href={projectHref(project.id, data.customer.id)}
            subtitle={[project.startDate && project.dueDate ? `${listDate(project.startDate)} – ${listDate(project.dueDate)}` : project.dueDate ? `Slutdatum ${listDate(project.dueDate)}` : "", facilityName(project.facilityId)].filter(Boolean).join(" · ") || "Ingen tidsram"}
            pill={{ label: project.status.label, tone: project.status.overdue ? "danger" : project.status.state === "IN_PROGRESS" ? "warning" : project.status.state === "READY_TO_CLOSE" || project.status.state === "CLOSED" ? "success" : "neutral" }} />)
          : <ListEmpty>Kunden har inga projekt ännu.</ListEmpty>}
      </ListGroup> : null}
      {/* History to open; Ny offert stands on the customer's first screen. */}
      {screen === "offerter" ? quotes ? <CustomerQuotes native customerId={customer.id} summary={{ ...quotes, canCreate: false }} />
        : <ListGroup testId="customer-quotes"><ListEmpty>Du saknar behörighet att se offerter.</ListEmpty></ListGroup> : null}
      {screen === "dokument" ? documents ? <DocumentsSection variant="native" customerId={customer.id} readOnly={Boolean(customer.deletedAt)} />
        : <ListGroup testId="documents-list"><ListEmpty>Du saknar behörighet att se kundens dokument.</ListEmpty></ListGroup> : null}
      {screen === "jobb" ? <>
        <ListGroup>
          <NativePickerRow label="Visa" display={`${kindLabels[kind]} (${data.tasks.counts[kind]})`}>
            <select aria-label="Uppgiftstyp" value={kind} onChange={(event) => setKind(event.target.value as CustomerCardKind)}>
              {(Object.keys(kindLabels) as CustomerCardKind[]).filter((value) => value !== "FORM" || (data.tasks.counts.FORM ?? 0) > 0).map((value) => <option key={value} value={value}>{kindLabels[value]} ({data.tasks.counts[value]})</option>)}
            </select>
          </NativePickerRow>
        </ListGroup>
        <ListGroup testId="customer-tasks">
          {tasks.length ? tasks.map((task) => <ListRow key={`${task.kind}-${task.id}`} type={task.kind === "WORK_ORDER" ? "work-order" : task.kind === "RISK_ASSESSMENT" ? "risk" : "control"} title={task.title || "Utan rubrik"} twoLines href={taskHref(task, isOwnCompany(data.customer) ? null : data.customer.id)}
            subtitle={[statusLabel(task.status), task.projectName || "Utan projekt", facilityName(task.facilityId)].filter(Boolean).join(" · ")} value={`${task.progress} %`} />)
            : <ListEmpty>Inga uppgifter av den här typen att visa.</ListEmpty>}
          {tasks.length < data.tasks.total ? <ListRow title={<span className="text-primary">{busy ? "Hämtar…" : "Visa fler"}</span>} chevron={false} onClick={() => { if (!busy) void load(kind, data.tasks.page + 1); }} /> : null}
        </ListGroup>
      </> : null}
      {screen === "platser" ? <>
        {mapStatus && showMap ? <div className="mb-2 mt-3 overflow-hidden rounded-[.875rem]" ref={mapBox}><PlaceMap status={mapStatus} label={`Karta över ${customerTitle(customer)}s platser`} focus={focus}
          points={data.facilities.filter((place) => place.latitude != null && place.longitude != null && place.isActive).map((place) => ({ id: place.id, latitude: place.latitude!, longitude: place.longitude!, label: placePath(data.facilities, place.id) }))} /></div> : null}
        {/* Kartan och Ny adress under trädet; inte på en plats eller ett formulärs skärm (the browser shows the footer only with the tree). */}
        {(() => {
          const footer = (mapStatus && data.facilities.some((place) => place.latitude != null)) || (placeEdit && !customer.deletedAt) ? <ListGroup>
            {mapStatus && data.facilities.some((place) => place.latitude != null) ? <ListRow type="customer" icon={MapPin} title={showMap ? "Dölj kartan" : "Visa på karta"} chevron={false} onClick={() => setShowMap((current) => !current)} testId="places-show-map" /> : null}
            {placeEdit && !customer.deletedAt ? <ListRow type="new" icon={Plus} title="Ny adress" onClick={startNewAddress} testId="place-new-top" /> : null}
          </ListGroup> : null;
          return <div className="mt-3">{data.facilities.length || newAddress ? placeList(footer) : <><ListGroup><ListEmpty>Kunden har inga platser ännu.</ListEmpty></ListGroup>{footer}</>}</div>;
        })()}
      </> : null}
    </NativePage> : null}
    {/* Undersidorna (2026-12-21): one part at a time under the band's tabs. A part that was opened stays, hidden, so a search
        or a form in it is still there (usePageParts). Översikt has the page's cards in two columns (2026-12-21): Kontaktuppgifter
        and the latest quotes to the left, the latest work to the right; the lists that can grow have the shared filter bar, rows or cards and Visa fler. */}
    {!native ? <div ref={panel} role="tabpanel" id="customer-panel" aria-label={CUSTOMER_TAB_LABEL[part]} data-testid="customer-part" data-part={part}>
      <Fragment key={round}>{offered.map((tab) => isOpened(tab) ? <div key={tab} hidden={tab !== part} className="space-y-6" data-customer-part={tab}>{parts[tab]()}</div> : null)}</Fragment>
    </div> : null}
  </div>;
}

/** Anläggningar's heading across the page with one line (2026-10-24, the prototype); the page on its way draws the same. */
function FacilitiesHeading({ own = false }: { own?: boolean }) {
  return <div className="customer-facilities-head">
    <h2 id="customer-facilities-heading" className="section-title">Anläggningar</h2>
    <p className="mt-0.5 text-xs leading-[1.4] text-muted-foreground">{own ? "Företagets egna adresser, objekt och underobjekt, till exempel verkstad, lager och fordon." : "Kundens adresser, objekt och underobjekt."} Välj en nivå i trädet för att se och hantera den.</p>
  </div>;
}

/** A tab with a list on its way: the filter bar's two rows and the grey rows in the list's frame, as the list draws them itself. */
function ListTabSkeleton() {
  const bar = (width: string) => <span className={`native-skeleton h-[var(--control-h)] max-w-full rounded-md ${width}`} />;
  return <div className="space-y-5" data-testid="customer-list-loading">
    <div className="space-y-2" aria-hidden="true">
      <div className="flex flex-wrap gap-2">{bar("w-96")}</div>
      <div className="flex flex-wrap gap-2">{bar("w-80 flex-1")}{bar("w-40")}{bar("w-36")}</div>
    </div>
    <div className="rounded-lg border bg-card px-4 py-3"><RowsSkeleton rows={7} label="Hämtar…" /></div>
  </div>;
}

/**
 * The customer's page on its way (2026-10-16: "sidan hoppar när den bygger och laddar innehåll"): the same header with the same tabs,
 * and the part the address asks for in its own shape – the name (the register row's, when it was opened from there) or a grey bar, the
 * header's buttons top right, and under them Översikt's cards, a list's filter bar and rows, or Anläggningar's
 * two panels with their least height – so nothing is pushed down or up when the card comes. Level 1 shows the menu's grey rows
 * (`ListSkeleton`).
 */
function CustomerCardSkeleton({ native, name, placeOpen, quotes, part, tabRow, embedded }: { native: boolean; name?: string; placeOpen: boolean; quotes: boolean; part: CustomerTab; tabRow: ReactNode; embedded: boolean }) {
  if (native) return <ListSkeleton rows={6} label="Läser kunden…" testId="native-customer-loading" />;
  const button = <span className="native-skeleton h-[var(--control-h)] w-28 rounded-md" aria-hidden="true" />;
  return <div className="space-y-6" aria-busy="true" data-testid="customer-card-loading">
    <span role="status" className="sr-only">Läser kunden och dess arbete…</span>
    {/* Ring <namn>, Navigera and Redigera top right: the first as wide as a call button with a name usually is. */}
    {embedded ? tabRow : <PageHeader title={name ?? <SkeletonText className="w-72" />} tabRow={tabRow}
      actions={<span className="contents" aria-hidden="true"><span className="native-skeleton h-[var(--control-h)] w-48 max-w-full rounded-md" />{button}{button}</span>} />}
    {part === "oversikt" ? <CardColumns from="narrow-pane"
      left={<><div data-section="contact"><Panel icon={Contact} title="Kontaktuppgifter" description="Kontaktpersoner, adress, kundnummer, anteckningar och särskilda krav.">
        {/* The read card's labels with grey values, so the panel has its own height from the first drawing. */}
        <dl className="grid gap-3 text-sm sm:grid-cols-2" aria-hidden="true">
          {CONTACT_LABELS.map((label) => <div key={label} className={label === "Anteckningar" || label === "Särskilda krav" ? "sm:col-span-2" : undefined}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5"><SkeletonText className="w-2/5" /></dd></div>)}
        </dl>
      </Panel></div>
      {quotes ? <div data-section="quotes"><Panel icon={FileText} area="quote" title="Offerter" description="Kundens offerter, senast ändrade först. Belopp exklusive moms."><RowsSkeleton rows={2} dense /></Panel></div> : null}</>}
      right={<>
        <div data-section="tasks"><Panel icon={ClipboardList} area="work-order" title="Uppgifter" description="De senast ändrade uppgifterna."><RowsSkeleton rows={2} dense /></Panel></div>
        <div data-section="projects"><Panel icon={FolderKanban} area="project" title="Projekt" description="De senast ändrade projekten."><RowsSkeleton rows={2} dense /></Panel></div>
      </>} />
      : part === "anlaggningar" ? <div className="customer-facilities"><FacilitiesHeading own={embedded} /><PlaceBrowserSkeleton placeOpen={placeOpen} /></div>
      : <ListTabSkeleton />}
  </div>;
}

/** "Visa alla (N)" under the latest few on Översikt: opens the tab with the whole list. */
function ShowAll({ total, onOpen, testId }: { total: number; onOpen: () => void; testId: string }) {
  if (total <= PREVIEW) return null;
  return <div className="mt-3 flex justify-center"><Button type="button" size="sm" variant="outline" onClick={onOpen} data-testid={testId}>{`Visa alla (${total})`}</Button></div>;
}

/** The register's link to a customer's card. */
export function CustomerCardLink({ customer }: { customer: Pick<CustomerItem, "id" | "name"> }) {
  return <Button asChild variant="outline"><Link aria-label={`Kundkort för ${customerTitle(customer)}`} href={`/?view=customers&customerId=${encodeURIComponent(customer.id)}`}>Kundkort</Link></Button>;
}
