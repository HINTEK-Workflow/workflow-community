import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/server";
import type { MaintenanceCaller } from "./model";
import { audit, requireMaintenance } from "./server";
import { companySymbolsSchema, MAX_COMPANY_SYMBOLS, newSymbolId, readCompanySymbols, type CompanySymbol } from "./map-symbols";

/**
 * Egna symboler on the server (2026-12-07; the rules: ./map-symbols.ts): the company's own map symbols, kept with its settings
 * (WorkspaceSettings.mapSymbols, migration 20261207160000_workspace_map_symbols) as { version, symbols }.
 *
 * Who: everyone who may read Underhåll sees them on the maps (they come with the map, ./image-map-server.ts); only who may change
 * Underhåll saves them. Every query is bound to the caller's company; every drawing is sanitised again on save and on read, and a
 * save with an older version is refused, so two people never overwrite each other. The column is read with parameterised SQL so the
 * code does not depend on a newly generated client.
 */
const STALE = "De egna symbolerna har ändrats av någon annan. Läs in kartan igen.";
export type CompanySymbolSet = { version: number; symbols: CompanySymbol[] };

/** The company's own symbols (none until it adds some). */
export async function companySymbolsOf(organizationId: string): Promise<CompanySymbolSet> {
  const rows = await prisma.$queryRaw<{ mapSymbols: unknown }[]>`SELECT "mapSymbols" FROM "WorkspaceSettings" WHERE "organizationId" = ${organizationId} LIMIT 1`;
  const stored = (rows[0]?.mapSymbols ?? {}) as { version?: unknown; symbols?: unknown };
  const version = Number.isInteger(stored.version) ? Number(stored.version) : 0;
  return { version, symbols: readCompanySymbols(stored.symbols) };
}

/**
 * Spara: the whole list at once. `version` is the one the person started from (0 for none yet). The list must pass the schema
 * (names, sanitised drawings, at most one replacement per built-in symbol, at most MAX_COMPANY_SYMBOLS).
 */
export async function saveCompanySymbols(caller: MaintenanceCaller, version: number, raw: unknown): Promise<CompanySymbolSet> {
  requireMaintenance(caller, "edit");
  const parsed = companySymbolsSchema.safeParse(raw);
  if (!parsed.success) throw new ApiError(422, parsed.error.issues[0]?.message || "De egna symbolerna kunde inte läsas.");
  const organizationId = caller.organizationId;
  await prisma.workspaceSettings.upsert({ where: { organizationId }, create: { organizationId }, update: {} });
  const next = { version: version + 1, symbols: parsed.data };
  const changed = await prisma.$executeRaw`UPDATE "WorkspaceSettings" SET "mapSymbols" = ${JSON.stringify(next)}::jsonb
    WHERE "organizationId" = ${organizationId} AND COALESCE(("mapSymbols"->>'version')::int, 0) = ${version}`;
  if (!changed) throw new ApiError(409, STALE);
  await audit(prisma, caller, "maintenance_map_symbols_saved", `Egna symboler på bildkartan: ${parsed.data.length}`);
  return next;
}

/** Skapa med AI → Behåll: one new symbol added to the list (read anew, so a change made meanwhile is kept). Returns its id. */
export async function addCompanySymbol(caller: MaintenanceCaller, symbol: { name: string; path: string; line?: boolean }): Promise<string> {
  requireMaintenance(caller, "edit");
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const current = await companySymbolsOf(caller.organizationId);
    if (current.symbols.length >= MAX_COMPANY_SYMBOLS) throw new ApiError(422, `Företaget har redan ${MAX_COMPANY_SYMBOLS} egna symboler. Ta bort någon först.`);
    const id = newSymbolId();
    try {
      await saveCompanySymbols(caller, current.version, [...current.symbols, { id, name: symbol.name, path: symbol.path, replaces: null, ...(symbol.line ? { line: true } : {}) }]);
      return id;
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 409) || attempt) throw error;
    }
  }
  throw new ApiError(409, STALE);
}

/** Ångra after Behåll: the symbol goes again, when it is still there. */
export async function removeCompanySymbol(caller: MaintenanceCaller, id: string) {
  requireMaintenance(caller, "edit");
  const current = await companySymbolsOf(caller.organizationId);
  if (!current.symbols.some((symbol) => symbol.id === id)) return;
  await saveCompanySymbols(caller, current.version, current.symbols.filter((symbol) => symbol.id !== id));
}
