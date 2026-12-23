import { prisma } from "@/lib/db";
import { normalizeCompanyOrgNumber } from "@/lib/kfid/org-number";
import { centralFieldInfo, centralSecret, saveCentralSecret, type CentralActor } from "@/lib/secrets/central-store";
import type { ConnectorDefinition } from "@/lib/integrations/engine/definition";
import type { RunTransport } from "@/lib/integrations/engine/run";
import { runSystemOperation, systemRows } from "@/lib/integrations/engine/system";

// Företagsuppslag (2026-10-03): the company's name and address from SCB's free company register (Företagsregistret,
// free since 2025-06-26) by organisation number. The key is personal to the product owner, stored sealed in the app and
// never sent to the browser. Without a key, or when SCB does not answer, the person types the name; nothing stops.

// Flytt M3 (Integrationsmotorn Del 2, 2026-12-20): the call is a definition run by the integration engine
// (lib/integrations/engine/system.ts) instead of request code of its own – the address, the key's place in the sign-in, the one
// call and which fields of the answer are Workflow's name, address, postal code and town are data below. The engine makes the call
// under its own network rules and reads the answer through the mapping. The key is where it was: a central key
// (lib/secrets/central-store.ts, 2026-10-25), handed to the call here; companyLookup keeps the hint and the end date.
// tests/system-connectors-parity.test.ts holds that the definition gives the same answers as the code it replaced.
export const COMPANY_REGISTER_DEFINITION: ConnectorDefinition = {
  schemaVersion: 3,
  baseUrl: "https://apiafr.scb.se/v1",
  auth: { type: "header", header: "X-API-Key", secret: "apiKey" },
  fields: [{ id: "apiKey", label: "API-nyckel", kind: "secret", required: true }],
  operations: [
    // The number is not marked as required only because this is also the definition's Kontrollera (the engine's rule: a GET
    // without required input). A call without a number is never made: the address cannot be built without it.
    { id: "entity", name: "Hämta företag", method: "GET", path: "/juridiskaenheter/{{input.number}}", inputs: [{ id: "number", label: "Organisationsnummer", required: false, type: "text" }],
      description: "Hämtar ett företags namn och postadress på organisationsnummer.", effect: "read", record: "customer", permission: "customers:read",
      returns: { kind: "record", fields: [
        { path: "namn", label: "Namn", type: "text", to: "name" },
        { path: "postAdress.gatuAdress", label: "Adress", type: "text", to: "address" },
        { path: "postAdress.postNr", label: "Postnummer", type: "text", to: "postalCode" },
        { path: "postAdress.postOrt", label: "Ort", type: "text", to: "city" },
      ] } },
  ],
  testOperation: "entity",
  timeoutMs: 5_000,
};

// validUntil (2026-10-03: "den är aktiv i två år"): when SCB's key stops working, so keys:alerts warns in time;
// alerted holds the warnings already sent for that date.
type Stored = { keyCipher?: string; keyHint?: string; updatedAt?: string; updatedBy?: string; validUntil?: string; alerted?: string[] };
const stored = async (): Promise<Stored> => {
  const row = await prisma.systemSettings.findUnique({ where: { id: "global" }, select: { companyLookup: true } });
  return (row?.companyLookup ?? {}) as Stored;
};

export async function companyLookupView() {
  const [value, info] = await Promise.all([stored(), centralFieldInfo("scb.apiKey")]);
  return { configured: info.present, keyHint: info.storage ? value.keyHint ?? null : null, storage: info.storage, updatedAt: value.updatedAt ?? null, updatedBy: value.updatedBy ?? null, validUntil: value.validUntil ?? null };
}

export async function saveCompanyLookupKey(key: string | null, actor: CentralActor) {
  // The key first (in the key vault too, where the installation has one): when that fails nothing of the save is kept.
  await saveCentralSecret("scb.apiKey", key?.trim() || null, actor);
  const next: Stored = key ? { keyHint: `…${key.trim().slice(-4)}`, updatedAt: new Date().toISOString(), updatedBy: actor.label } : { updatedAt: new Date().toISOString(), updatedBy: actor.label };
  await prisma.systemSettings.upsert({ where: { id: "global" }, update: { companyLookup: next }, create: { id: "global", companyLookup: next } });
}

/** The day SCB's key stops working (YYYY-MM-DD), or null; a new date starts the warnings over. */
export async function saveCompanyLookupValidUntil(validUntil: string | null, actor: string) {
  const current = await stored();
  const next: Stored = { ...current, validUntil: validUntil ?? undefined, alerted: [], updatedAt: new Date().toISOString(), updatedBy: actor };
  await prisma.systemSettings.upsert({ where: { id: "global" }, update: { companyLookup: next }, create: { id: "global", companyLookup: next } });
}

export type FoundCompany = { name: string; address: string; postalCode: string; city: string };

/** The company behind a valid ten-digit number, or null (no key, not found, or SCB did not answer). */
export async function lookupCompany(digits: string, keyOverride?: string): Promise<FoundCompany | null> {
  // Never a personal number (enskild firma, 2026-11-04): it is not sent to SCB, whatever calls this.
  if (!normalizeCompanyOrgNumber(digits)) return null;
  const key = keyOverride ?? await centralSecret("scb.apiKey");
  if (!key) return null;
  return lookupInRegister(digits, key);
}

/**
 * The lookup itself, through the engine: the number with the century prefix first, then as it is. 404 means "try the next way of
 * writing it"; any other refusal, no contact, or an answer that cannot be read means no answer – the person types the name.
 * `transport` is for the tests alone.
 */
export async function lookupInRegister(digits: string, key: string, transport?: RunTransport): Promise<FoundCompany | null> {
  // SCB writes a legal entity's number with the century prefix 16, so the plain number is tried too.
  for (const candidate of [`16${digits}`, digits]) {
    try {
      const result = await runSystemOperation({ definition: COMPANY_REGISTER_DEFINITION, operationId: "entity", values: { settings: {}, secrets: { apiKey: key }, input: { number: candidate } }, transport });
      if (result.status === 404) continue;
      if (!result.ok || result.json === undefined) return null;
      const [entity] = systemRows(COMPANY_REGISTER_DEFINITION, "entity", result.json);
      if (!entity?.name) continue;
      const text = (value: unknown) => (typeof value === "string" ? value : "");
      return { name: text(entity.name), address: text(entity.address), postalCode: text(entity.postalCode), city: text(entity.city) };
    } catch { return null; }
  }
  return null;
}
