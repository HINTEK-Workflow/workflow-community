export type LegalType = "TERMS" | "PRIVACY" | "DPA" | "CREDIT_TERMS" | "BETA";
export type RequiredLegalType = "TERMS" | "PRIVACY" | "DPA" | "BETA";

/**
 * The documents a company must have accepted: the terms (the beta terms instead while it is a beta company, 2026-12-02),
 * the privacy policy, and the DPA with Cloud. When the beta ends the terms apply again.
 */
export function requiredLegalTypes(storageMode: "LOCAL" | "HINTEK_CLOUD", beta = false): RequiredLegalType[] {
  return [beta ? "BETA" : "TERMS", "PRIVACY", ...(storageMode === "HINTEK_CLOUD" ? (["DPA"] as const) : [])];
}

export function isLegalDocumentRequired(type: LegalType, storageMode: "LOCAL" | "HINTEK_CLOUD", beta = false) {
  return (requiredLegalTypes(storageMode, beta) as LegalType[]).includes(type);
}

/**
 * Whether a document type is shown to the company at all: the beta terms only to a beta company, and the ordinary terms not
 * while it is one (they come back, with the usual approval box, when the beta ends).
 */
export function legalTypeShown(type: LegalType, beta: boolean) {
  if (type === "BETA") return beta;
  if (type === "TERMS") return !beta;
  return true;
}
