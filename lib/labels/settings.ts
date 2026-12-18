import { z } from "zod";
import { CUSTOM_FORMAT_ID, DEFAULT_FORMAT_ID, LABEL_FORMATS, OWN_ID, findFormat, sanitizeCustom, type CustomFormat, type LabelFormat } from "./formats";
import { MAX_COPIES, type Orientation } from "./layout";

/**
 * QR-etiketter – inställningar, profiler och egna format (2026-12-10). The printer and its labels belong to the device
 * (the computer beside the label printer, the phone that prints over AirPrint), so they are remembered on the device, in the
 * browser's own store under one key: the latest settings, named profiles and own sizes. Nothing personal is kept – sizes,
 * choices and a printer's name – and what is read back is checked field by field, so a damaged or old value falls back to
 * the defaults. Pure: the store itself is read and written in features/labels/use-label-store.ts.
 */

export const LABEL_STORE_KEY = "workflow.labels.v1";
export const MAX_PROFILES = 20;
export const MAX_OWN_FORMATS = 20;

/** Through the operating system's print dialog (every printer with a driver), or straight to the DYMO program. */
export type PrinterChoice = "system" | "dymo";

export type LabelSettings = {
  formatId: string;
  /** The size under Eget mått while it is entered. */
  custom: CustomFormat;
  orientation: Orientation;
  /** The margin inside each label, mm. */
  paddingMm: number;
  /** How many of each label. */
  copies: number;
  showTitle: boolean;
  showDetails: boolean;
  /** A frame to cut along: null = as the format has it. */
  frame: boolean | null;
  printer: PrinterChoice;
  /** The DYMO printer last chosen, by its name in the DYMO program. */
  dymoPrinter: string;
};

export type LabelProfile = { id: string; name: string; settings: LabelSettings };
export type LabelStore = { version: 1; last: LabelSettings; profiles: LabelProfile[]; formats: CustomFormat[] };

export const PADDING_MAX_MM = 10;

export function defaultSettings(): LabelSettings {
  return {
    formatId: DEFAULT_FORMAT_ID, custom: sanitizeCustom({}), orientation: "landscape", paddingMm: 3, copies: 1,
    showTitle: true, showDetails: true, frame: null, printer: "system", dymoPrinter: "",
  };
}

export const emptyStore = (): LabelStore => ({ version: 1, last: defaultSettings(), profiles: [], formats: [] });

/** A name or a printer's name: one line, no control characters, of reasonable length. */
export const plainName = (value: unknown, max = 60) => (typeof value === "string" ? value : "")
  .replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

const number = (low: number, high: number) => z.number().finite().transform((value) => Math.min(high, Math.max(low, value)));
const customShape = z.object({ id: z.string(), name: z.string(), kind: z.enum(["sheet", "roll"]), widthMm: z.number(), heightMm: z.number(), marginMm: z.number(), gapMm: z.number() }).partial();

/** One field at a time: a wrong field gets its default, the rest is kept. */
export function sanitizeSettings(input: unknown, own: readonly CustomFormat[] = []): LabelSettings {
  const base = defaultSettings();
  const value = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const pick = <T>(schema: z.ZodType<T>, raw: unknown, fallback: T): T => { const parsed = schema.safeParse(raw); return parsed.success ? parsed.data : fallback; };
  const formatId = typeof value.formatId === "string" && (value.formatId === CUSTOM_FORMAT_ID || LABEL_FORMATS.some((format) => format.id === value.formatId) || own.some((format) => format.id === value.formatId))
    ? value.formatId : base.formatId;
  const custom = customShape.safeParse(value.custom);
  return {
    formatId,
    custom: sanitizeCustom({ ...(custom.success ? custom.data : {}), id: CUSTOM_FORMAT_ID }),
    orientation: pick(z.enum(["landscape", "portrait"]), value.orientation, base.orientation),
    paddingMm: Math.round(pick(number(0, PADDING_MAX_MM), value.paddingMm, base.paddingMm) * 10) / 10,
    copies: Math.round(pick(number(1, MAX_COPIES), value.copies, base.copies)),
    showTitle: pick(z.boolean(), value.showTitle, base.showTitle),
    showDetails: pick(z.boolean(), value.showDetails, base.showDetails),
    frame: pick(z.boolean().nullable(), value.frame, base.frame),
    printer: pick(z.enum(["system", "dymo"]), value.printer, base.printer),
    dymoPrinter: plainName(value.dymoPrinter, 120),
  };
}

/** The store as read from the device: anything unreadable gives the defaults. */
export function parseStore(raw: string | null | undefined): LabelStore {
  if (!raw || raw.length > 100_000) return emptyStore();
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return emptyStore(); }
  if (!data || typeof data !== "object" || (data as { version?: unknown }).version !== 1) return emptyStore();
  const value = data as Record<string, unknown>;
  const formats = (Array.isArray(value.formats) ? value.formats : []).flatMap((entry) => {
    const parsed = customShape.safeParse(entry);
    if (!parsed.success || typeof parsed.data.id !== "string" || !OWN_ID.test(parsed.data.id)) return [];
    const format = sanitizeCustom(parsed.data);
    return format.name ? [format] : [];
  }).slice(0, MAX_OWN_FORMATS);
  const profiles = (Array.isArray(value.profiles) ? value.profiles : []).flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const profile = entry as Record<string, unknown>;
    const name = plainName(profile.name);
    return typeof profile.id === "string" && /^p-[a-z0-9]{1,24}$/.test(profile.id) && name ? [{ id: profile.id, name, settings: sanitizeSettings(profile.settings, formats) }] : [];
  }).slice(0, MAX_PROFILES);
  return { version: 1, last: sanitizeSettings(value.last, formats), profiles, formats };
}

export const serializeStore = (store: LabelStore) => JSON.stringify(store);

const newId = (prefix: string, taken: readonly string[]) => {
  for (let index = taken.length + 1; ; index += 1) { const id = `${prefix}${index.toString(36)}`; if (!taken.includes(id)) return id; }
};

/** Saves the settings under a name; the same name again replaces that profile. */
export function saveProfile(store: LabelStore, name: string, settings: LabelSettings): { store: LabelStore; id: string } {
  const clean = plainName(name);
  if (!clean) throw new Error("Ge profilen ett namn.");
  const existing = store.profiles.find((profile) => profile.name.toLowerCase() === clean.toLowerCase());
  if (!existing && store.profiles.length >= MAX_PROFILES) throw new Error(`Högst ${MAX_PROFILES} profiler. Ta bort en först.`);
  const id = existing?.id ?? newId("p-", store.profiles.map((profile) => profile.id));
  const profile = { id, name: clean, settings: sanitizeSettings(settings, store.formats) };
  return { store: { ...store, profiles: existing ? store.profiles.map((item) => (item.id === id ? profile : item)) : [...store.profiles, profile] }, id };
}

export const removeProfile = (store: LabelStore, id: string): LabelStore => ({ ...store, profiles: store.profiles.filter((profile) => profile.id !== id) });

/** Saves the size being entered under a name, as an own format to choose later. */
export function saveOwnFormat(store: LabelStore, name: string, custom: CustomFormat): { store: LabelStore; id: string } {
  const clean = plainName(name);
  if (!clean) throw new Error("Ge formatet ett namn.");
  const existing = store.formats.find((format) => format.name.toLowerCase() === clean.toLowerCase());
  if (!existing && store.formats.length >= MAX_OWN_FORMATS) throw new Error(`Högst ${MAX_OWN_FORMATS} egna format. Ta bort ett först.`);
  const id = existing?.id ?? newId("own-", store.formats.map((format) => format.id));
  const format = sanitizeCustom({ ...custom, id, name: clean });
  return { store: { ...store, formats: existing ? store.formats.map((item) => (item.id === id ? format : item)) : [...store.formats, format] }, id };
}

/** Removes an own format; settings and profiles that used it go back to the default format. */
export function removeOwnFormat(store: LabelStore, id: string): LabelStore {
  const formats = store.formats.filter((format) => format.id !== id);
  const fix = (settings: LabelSettings) => (settings.formatId === id ? { ...settings, formatId: DEFAULT_FORMAT_ID } : settings);
  return { ...store, formats, last: fix(store.last), profiles: store.profiles.map((profile) => ({ ...profile, settings: fix(profile.settings) })) };
}

/** The format the settings point at. */
export const settingsFormat = (settings: LabelSettings, store: Pick<LabelStore, "formats">): LabelFormat => findFormat(settings.formatId, store.formats, settings.custom);

/** Whether each label gets a frame: the person's choice, otherwise the format's own. */
export const settingsFrame = (settings: LabelSettings, format: LabelFormat) => settings.frame ?? Boolean(format.frame);
