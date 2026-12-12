/**
 * Mallbanken (beslut 2026-12-11, ärende #68): the templates of the product's own that may be shown to anyone – read as plain text
 * on a public page, downloaded as an empty PDF and as a form file, and opened as a copy in the demo's form editor.
 *
 * This list is the ONLY way a template gets a public address. It holds the ten rounds and Riskbedömning; the forms for electrical
 * work and measuring, Kontroll före idrifttagning and Planering are not on it, and nothing from a company's own library ever is.
 * An address is the neutral short name here, never a form's internal id, and never the form's content.
 */
export const TEMPLATE_BANK = [
  { slug: "skyddsrond", formId: "hintek-skyddsrond" },
  { slug: "riskbedomning", formId: "hintek-riskbedomning" },
  { slug: "brandskydd", formId: "hintek-brandskydd" },
  { slug: "lyft-och-fallskydd", formId: "hintek-lyft-fallskydd" },
  { slug: "daglig-tillsyn-truck", formId: "hintek-truck-daglig" },
  { slug: "reservkraft", formId: "hintek-reservkraft" },
  { slug: "tillsyn-vattenkraft", formId: "hintek-driftrond-vattenkraft" },
  { slug: "tillsyn-pumpstation", formId: "hintek-pumpstation" },
  { slug: "tillsyn-ventilation", formId: "hintek-ventilation" },
  { slug: "tillsyn-tryckkarl", formId: "hintek-trycksatta" },
  { slug: "tillsyn-hiss", formId: "hintek-hiss" },
] as const;
export type TemplateSlug = (typeof TEMPLATE_BANK)[number]["slug"];
export const TEMPLATE_SLUGS = TEMPLATE_BANK.map((entry) => entry.slug) as readonly TemplateSlug[];
export const isTemplateSlug = (value: unknown): value is TemplateSlug => typeof value === "string" && (TEMPLATE_SLUGS as readonly string[]).includes(value);


/** A downloaded file's name: the neutral short name, never an internal id. */
export const templateFileName = (slug: TemplateSlug, extension: "pdf" | "json") => `mall-${slug}.${extension}`;
