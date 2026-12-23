import { Prisma } from "@prisma/client";

/**
 * Skyddet mot SQL-injektion (ärende #78, 2026-12-18), en plats för hela appen:
 * - Värden går alltid som parametrar: Prisma.sql`… ${value} …` eller $queryRaw`…`, aldrig inbakade i SQL-texten.
 * - Namn på tabeller, kolumner och alias kommer bara från koden och går genom sqlIdentifier().
 * - Sökord till LIKE/ILIKE går genom likeContains()/escapeLike(), så % och _ söks som vanliga tecken.
 * tests/sql-safety.test.ts stoppar $queryRawUnsafe, $executeRawUnsafe, Prisma.raw och egna LIKE-escapar utanför sin lista.
 */

/** LIKE/ILIKE wildcards matched literally; PostgreSQL's default escape character is the backslash. */
export const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");

/** `%text%` for ILIKE with the text matched literally. Always a bound value, never SQL text. */
export const likeContains = (value: string) => `%${escapeLike(value)}%`;

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

/** A table, column or alias name from the code (never from a request), double-quoted. Anything else throws. */
export function sqlIdentifier(name: string): Prisma.Sql {
  if (!IDENTIFIER.test(name)) throw new Error(`Ogiltigt namn i SQL: ${JSON.stringify(name)}`);
  return Prisma.raw(`"${name}"`);
}

/** `alias."column"`, both names from the code. */
export const sqlColumn = (alias: string, column: string) => Prisma.sql`${sqlIdentifier(alias)}.${sqlIdentifier(column)}`;
