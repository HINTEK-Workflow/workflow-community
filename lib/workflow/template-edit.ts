import { validateFormDocument } from "./form-document";
import { normalizeFormDocument, type EditorDocument } from "./form-editor";
import type { BankTemplate } from "./template-bank";

// Öppna och redigera mall utan konto (beslut 2026-12-12): a template from Mallbanken as a visitor has changed it, on the public page
// /mallar/<namn>/redigera. Pure functions; the changes live only in the visitor's page and nothing here is sent or stored.

export type TemplateEdit = { name: string; document: EditorDocument };

/** Who the form file says made it: the visitor's own changes are never put in the installation's name. */
export const EDITED_TEMPLATE_PUBLISHER = "Egen mall";

/** The template as it is opened: its own name and its sections, read as the form editor reads every form. */
export const startTemplateEdit = (template: BankTemplate): TemplateEdit => ({ name: template.name, document: normalizeFormDocument(template.form.document) });

/**
 * The changed template in the same shape as the original, so the same PDF and form file are made from it. A new name is also the
 * heading of the PDF. `id` is the form's own from here on: the import skips a form whose id the company already has, and the original is
 * in every Workflow.
 */
export function editedTemplate(template: BankTemplate, edit: TemplateEdit, id: string): BankTemplate {
  const name = edit.name.trim();
  const renamed = name !== template.name;
  return {
    ...template, name,
    form: {
      ...template.form, id,
      meta: { ...template.form.meta, name, ...(renamed ? { displayName: "" } : {}) },
      document: renamed ? { ...edit.document, report: { ...edit.document.report, title: name } } : edit.document,
    },
  };
}

/** What has to be corrected before a file can be made, or null. `blockId`: where on the sheet. */
export function templateEditProblem(edit: TemplateEdit): { message: string; blockId?: string } | null {
  if (!edit.name.trim()) return { message: "Skriv ett namn på mallen." };
  if (!edit.document.blocks.some((section) => section.blocks.length)) return { message: "Mallen är tom. Lägg till minst ett fält." };
  const issue = validateFormDocument(edit.document).issues[0];
  return issue ? { message: issue.message, blockId: issue.blockId } : null;
}
