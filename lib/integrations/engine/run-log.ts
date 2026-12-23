import { prisma } from "@/lib/db";
import { type RunKind, type RunOutcome, type RunRow, type RunVia } from "./run-words";

export { RUN_KINDS, RUN_VIAS, type RunKind, type RunRow, type RunVia } from "./run-words";

/**
 * Körloggen (Integrationsmotorn Del 2, 2026-12-20): one row per call a company's connection makes – when, which connection
 * and call, through what (a person, HINTEGO ai, the person's own AI app, Workflow's own code), the status and the time it took.
 *
 * - Never content: no address, no input value, no part of a request or an answer, no key and no token. The type below is all a
 *   row can hold, and the database has the same closed lists (CHECK).
 * - The company's own: every row names the company, every read names it too, and the rows go with the company.
 * - Limited: rows older than RUN_LOG_LIMITS.days are removed when a new one is written, and a company never keeps more than
 *   RUN_LOG_LIMITS.rowsPerCompany. No job of its own is needed for that.
 * - Never in the way: writing the log can never fail a call. A row that cannot be written is dropped.
 */
export const RUN_LOG_LIMITS = {
  /** Days a row is kept. */
  days: 90,
  /** Rows one company keeps at most; the oldest go first. */
  rowsPerCompany: 5_000,
  /** Rows shown at once on the page. */
  shown: 50,
  /** The row limit is checked every this many rows written (per process and company), and on the first one. */
  capEvery: 50,
} as const;

/** Who a call is made for, as the log names it. */
export type RunSource = { via: RunVia; actorId?: string | null };
export type RunEntry = {
  organizationId: string; templateId: string; operationId: string; kind: RunKind; via: RunVia; actorId?: string | null;
  ok: boolean; status: number | null; outcome: RunOutcome; durationMs: number;
};

const written = new Map<string, number>();

/** Removes what is too old, and what is beyond the company's row limit. Every statement names the company. */
export async function pruneRuns(organizationId: string, now = new Date(), limits: { days: number; rowsPerCompany: number } = RUN_LOG_LIMITS) {
  const cutoff = new Date(now.getTime() - limits.days * 86_400_000);
  const old = await prisma.connectorRun.deleteMany({ where: { organizationId, createdAt: { lt: cutoff } } });
  // Beyond the limit: the oldest rows, by their own ids, a batch at a time (the next call takes more when a company had very many).
  const beyond = await prisma.connectorRun.findMany({ where: { organizationId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: limits.rowsPerCompany, take: 1_000, select: { id: true } });
  const over = beyond.length ? await prisma.connectorRun.deleteMany({ where: { organizationId, id: { in: beyond.map((row) => row.id) } } }) : { count: 0 };
  return old.count + over.count;
}

/** Writes one row. Never throws: the log must never fail the call it describes. */
export async function logRun(entry: RunEntry): Promise<void> {
  try {
    await prisma.connectorRun.create({ data: {
      organizationId: entry.organizationId, templateId: entry.templateId, operationId: entry.operationId.slice(0, 40) || "-", kind: entry.kind, via: entry.via, actorId: entry.actorId ?? null,
      ok: entry.ok, status: entry.status !== null && entry.status >= 100 && entry.status <= 599 ? entry.status : null, outcome: entry.outcome, durationMs: Math.max(0, Math.min(Math.round(entry.durationMs), 2_000_000_000)),
    } });
    const count = (written.get(entry.organizationId) ?? 0) + 1;
    written.set(entry.organizationId, count);
    if (count === 1 || count % RUN_LOG_LIMITS.capEvery === 0) await pruneRuns(entry.organizationId);
    else await prisma.connectorRun.deleteMany({ where: { organizationId: entry.organizationId, createdAt: { lt: new Date(Date.now() - RUN_LOG_LIMITS.days * 86_400_000) } } });
  } catch { /* dropped: see above */ }
}

/** The company's latest rows, newest first, for one connection or all of them. Only this company's rows, and nothing but what a row holds. */
export async function companyRuns(organizationId: string, templateId?: string): Promise<RunRow[]> {
  const rows = await prisma.connectorRun.findMany({
    where: { organizationId, ...(templateId ? { templateId } : {}) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: RUN_LOG_LIMITS.shown,
    select: { id: true, createdAt: true, templateId: true, operationId: true, kind: true, via: true, ok: true, status: true, outcome: true, durationMs: true, template: { select: { name: true } } },
  });
  return rows.map((row) => ({ id: row.id, at: row.createdAt.toISOString(), templateId: row.templateId, connector: row.template.name, operationId: row.operationId, kind: row.kind as RunKind, via: row.via as RunVia, ok: row.ok, status: row.status, outcome: row.outcome as RunOutcome, durationMs: row.durationMs }));
}
