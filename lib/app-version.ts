/**
 * The version built into the app (next.config.ts), or "" outside a build. For code on the app's first page: lib/release-notes.ts has
 * the same answer (currentAppVersion) but carries every version's texts with it (2026-12-13).
 */
export const builtAppVersion = () => process.env.NEXT_PUBLIC_APP_VERSION ?? "";
