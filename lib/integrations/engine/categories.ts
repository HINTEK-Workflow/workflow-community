/**
 * Integrationsmotorn (#77): the words the pages show. Kept apart from ./definition.ts, which reads the network rules of the server,
 * so a page can import them without the server's modules.
 */
export const CONNECTOR_CATEGORIES = ["accounting", "payroll", "wholesale", "machines", "web", "messages", "other"] as const;
export type ConnectorCategory = (typeof CONNECTOR_CATEGORIES)[number];
export const CATEGORY_LABEL: Record<ConnectorCategory, string> = {
  accounting: "Bokföring", payroll: "Lön", wholesale: "Grossister och artiklar", machines: "Maskiner", web: "Webb", messages: "Meddelanden", other: "Övrigt",
};
/** A template's short stable name: a-z, 0-9 and dashes, not first or last (the same CHECK as the database). */
export const TEMPLATE_KEY = /^[a-z0-9]([a-z0-9-]{0,46}[a-z0-9])?$/;

export type TemplateStatus = "draft" | "published" | "retired";
export const TEMPLATE_STATUS_LABEL: Record<TemplateStatus, string> = { draft: "Utkast", published: "Publicerad", retired: "Tillbakadragen" };
