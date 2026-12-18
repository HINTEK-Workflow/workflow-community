/**
 * The only addresses the DYMO adapter talks to (lib/labels/dymo.ts): the local web service of the maker's program DYMO
 * Connect on the person's own computer, https on 127.0.0.1 and its ten fixed ports. Kept here, free of imports, so the
 * content policy (lib/security/csp.ts) names exactly the same addresses and nothing else.
 */
export const DYMO_HOST = "127.0.0.1";
export const DYMO_PORTS: readonly number[] = Array.from({ length: 10 }, (_, index) => 41951 + index);
export const DYMO_ORIGINS: readonly string[] = DYMO_PORTS.map((port) => `https://${DYMO_HOST}:${port}`);
