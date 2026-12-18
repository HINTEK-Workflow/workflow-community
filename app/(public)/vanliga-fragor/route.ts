import { formerPageRedirect } from "@/lib/former-pages";

export const dynamic = "force-dynamic";

/** Vanliga frågor is a part of the start page since 2026-12-17 (ärende #75): the old address answers 301 to it (lib/former-pages.ts). */
export function GET() {
  return formerPageRedirect("/vanliga-fragor");
}
