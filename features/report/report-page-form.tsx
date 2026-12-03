"use client";

import { clientExtensions } from "@ee/client";

/**
 * The form on /rapportera, from the commercial part (ee/); nothing without it (the page answers 404 there). A signed-in person is
 * told that their issues are in Workflow under Ärenden (2026-12-03).
 */
export function ReportPageForm({ source, page, signedIn }: { source?: "demo"; page?: string; signedIn?: boolean }) {
  const Form = clientExtensions.ReportForm;
  return Form ? <Form source={source} page={page} signedIn={signedIn} /> : null;
}
