import type { BuiltinForm } from "./builtin-forms";
import { riskForm } from "./builtin-risk-form";
import { ROUND_FORMS } from "./builtin-rounds";
import type { FormDocument } from "./form-document";
import { formCategoryLabel } from "./form-publish";
import { TEMPLATE_BANK, TEMPLATE_SLUGS, type TemplateSlug } from "./template-bank-list";

export { TEMPLATE_BANK, TEMPLATE_SLUGS, isTemplateSlug, templateFileName, type TemplateSlug } from "./template-bank-list";

// Mallbanken: the templates on the list (./template-bank-list) as forms, as plain text and as files. The list is kept in a file
// of its own so a page that only needs the names does not carry every form.

/** The forms the list may point at: the rounds and Riskbedömning, nothing else. */
const SOURCES: readonly BuiltinForm[] = [...ROUND_FORMS, riskForm];

export type BankTemplate = { slug: TemplateSlug; form: BuiltinForm; name: string; description: string; category: string };

/** The template with this short name, or null: an unknown name – and every form that is not on the list – has no template. */
export function bankTemplate(slug: unknown): BankTemplate | null {
  const entry = TEMPLATE_BANK.find((item) => item.slug === slug);
  const form = entry ? SOURCES.find((item) => item.id === entry.formId) : undefined;
  if (!entry || !form) return null;
  return { slug: entry.slug, form, name: form.meta.name, description: form.meta.description, category: formCategoryLabel(form.meta.category) };
}
export const bankTemplates = (): BankTemplate[] => TEMPLATE_SLUGS.map((slug) => bankTemplate(slug)).filter((item): item is BankTemplate => item !== null);

// ---------- the template as plain text ----------

/** One thing in a template, as a reader sees it: what it is called, what is filled in, and its points or columns. */
export type OutlineRow = {
  kind: "field" | "checklist" | "table" | "note" | "text" | "heading" | "signature" | "computed" | "images" | "summary" | "matrix";
  label: string;
  /** In the editor's own words: "Tal (bar)", "Ja/nej", "Checklista: OK, Ej OK eller Ej aktuellt" … Empty for a plain text. */
  what: string;
  /** A checklist's points, a table's columns, a choice's alternatives. */
  items: string[];
  /** A help text, an info card's text or a signature's statement. */
  text: string;
};
export type OutlineSection = { title: string; description: string; rows: OutlineRow[] };

type Block = FormDocument["blocks"][number];
type Leaf = Exclude<Block, { type: "section" } | { type: "columns" }>;

const unit = (value: string) => (value ? ` (${value})` : "");
const FIELD_WORDS: Record<string, string> = { text: "Textfält", textarea: "Lång text", number: "Tal", date: "Datum", datetime: "Datum och tid", choice: "Enval", yesno: "Ja/nej" };
const COLUMN_WORDS: Record<string, string> = { ...FIELD_WORDS, formula: "räknas ut", images: "bild", check: "kryssruta", assessment: "OK, Ej OK eller Ej aktuellt", scale: "skala" };

function row(block: Leaf): OutlineRow | null {
  switch (block.type) {
    case "pagebreak": return null;
    case "heading": return { kind: "heading", label: block.text, what: "", items: [], text: "" };
    case "text": return block.text ? { kind: "text", label: "", what: "", items: [], text: block.text } : null;
    case "note": return { kind: "note", label: block.title, what: "", items: [], text: block.text };
    case "field": return {
      kind: "field", label: block.label, what: `${block.input === "number" && block.unit ? "Mätvärde" : FIELD_WORDS[block.input] ?? "Fält"}${unit(block.unit)}`,
      items: block.input === "choice" ? [...block.options] : [], text: block.help,
    };
    case "checklist": return {
      kind: "checklist", label: block.label, what: block.mode === "check" ? "Checklista: varje punkt kryssas av" : "Checklista: varje punkt bedöms OK, Ej OK eller Ej aktuellt",
      items: block.items.map((item) => item.text), text: block.help,
    };
    case "table": return {
      kind: "table", label: block.label, what: block.layout === "cards" ? `Ett kort per ${(block.itemLabel || "rad").toLowerCase()}, med` : "Tabell med kolumnerna",
      // What kind of answer a column takes, unless it is plain text or the column is called just that ("Bild").
      items: block.columns.map((column) => {
        const word = ["text", "textarea"].includes(column.input) ? "" : (COLUMN_WORDS[column.input] ?? "").toLowerCase();
        return `${column.label}${unit(column.unit)}${word && word !== column.label.trim().toLowerCase() ? ` – ${word}` : ""}`;
      }),
      text: block.help,
    };
    case "computed": return { kind: "computed", label: block.label, what: `Räknas ut${unit(block.unit)}`, items: [], text: block.help };
    case "images": return { kind: "images", label: block.label, what: block.accept === "files" ? "Bilder eller filer" : "Bilder", items: [], text: block.help };
    case "signature": return { kind: "signature", label: block.label, what: "Signatur: namn och bekräftelse", items: [], text: block.statement };
    case "summary": return { kind: "summary", label: block.label, what: "Sammanfattning: godkända, avvikelser och kommentar", items: [], text: block.help };
    case "matrix": return { kind: "matrix", label: block.label, what: "Riskmatris med nivåer", items: block.bands.map((band) => band.label), text: "" };
    default: return null;
  }
}

/**
 * The template's content in reading order: its sections with what each holds. Blocks outside a section form a section without a
 * heading. Only what the form itself says – labels, points, columns and help texts; no values, since a template has none.
 */
export function templateOutline(document: FormDocument): OutlineSection[] {
  const sections: OutlineSection[] = [];
  let loose: OutlineSection | null = null;
  const rows = (blocks: readonly Leaf[]) => blocks.map(row).filter((item): item is OutlineRow => item !== null);
  for (const block of document.blocks) {
    if (block.type === "section") {
      loose = null;
      const found = rows(block.blocks);
      if (block.title || found.length) sections.push({ title: block.title, description: block.description, rows: found });
      continue;
    }
    const found = rows(block.type === "columns" ? block.columns.flat() : [block]);
    if (!found.length) continue;
    if (!loose) { loose = { title: "", description: "", rows: [] }; sections.push(loose); }
    loose.rows.push(...found);
  }
  return sections;
}

/** How many points a reader checks or fills in: checklist points, fields, tables, signatures. For the short line on a card. */
export function templatePointCount(document: FormDocument) {
  return templateOutline(document).reduce((sum, section) => sum + section.rows.reduce((inner, item) => inner + (item.kind === "checklist" ? item.items.length : ["field", "table", "signature", "images", "computed"].includes(item.kind) ? 1 : 0), 0), 0);
}

// ---------- the template as files ----------

/** The same format as lib/kfid/form-share.ts writes (FORM_SHARE_FORMAT, version 1); kept as plain words so the browser needs no server code. */
export const TEMPLATE_FILE_FORMAT = "hintek-workflow-forms";

/**
 * The template as a form file, the format Importera läser. It is NOT signed: a signature is made by a server for a publisher it
 * knows, and this file is made where the visitor is. The one who imports it gets a draft to review, told that the publisher could
 * not be verified – the same as for any file that did not come from a Workflow server.
 */
export function templateFormFile(template: BankTemplate, input: { publisher: string; exportedAt: string }) {
  const { name, displayName, description, color, icon, category, allowStandalone, allowInProject } = template.form.meta;
  return {
    format: TEMPLATE_FILE_FORMAT, formatVersion: 1 as const, exportedAt: input.exportedAt, exportedBy: { name: input.publisher, hintek: false },
    forms: [{ sourceTemplateId: template.form.id, sourceVersion: null, publisherName: input.publisher, meta: { name, displayName, description, color, icon, category, allowStandalone, allowInProject }, document: template.form.document }],
  };
}
