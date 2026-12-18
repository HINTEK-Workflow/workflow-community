import { formLeafBlocks, formProgress, initialFormValues } from "./form-document";
import { formDisplayName } from "./form-publish";
import { createWorkflowPdfReport, defaultWorkflowReportOptions } from "./report";
import type { ReportFontBytes } from "./report-fonts";
import type { BankTemplate } from "./template-bank";

/** The mark after the code on the first page: the document is an empty template, not a filled-in protocol. */
export const TEMPLATE_PDF_MARK = "MALL";

/**
 * A template from Mallbanken (./template-bank) as an empty PDF, drawn by the same engine as every form's "Tom blankett": the
 * sections, the points and the empty fields to fill in by hand. No company's data, no values. It runs where it is called – in the
 * visitor's browser on the public template page – so no server does any work for a guest.
 */
export async function templateBlankPdf(template: BankTemplate, input: { company: string; /** The visitor's own logo (PNG or JPG) in the head instead of the name. */ logoBytes?: Uint8Array | null; fontBytes: ReportFontBytes; createdAt?: Date }): Promise<Uint8Array> {
  // Uppgift, Projekt and Kund are Workflow's own words; a template with a date of its own asks for what the paper needs.
  const asksDate = formLeafBlocks(template.form.document).some((block) => block.type === "field" && (block.input === "date" || block.input === "datetime"));
  const document = asksDate ? { ...template.form.document, report: { ...template.form.document.report, taskFacts: false } } : template.form.document;
  const values = initialFormValues(document);
  const name = formDisplayName(template.form.meta);
  return createWorkflowPdfReport({
    company: input.company, logoBytes: input.logoBytes, mark: TEMPLATE_PDF_MARK, fontBytes: input.fontBytes, options: defaultWorkflowReportOptions, blank: true, byHand: true, createdAt: input.createdAt,
    tasks: [{ id: `mall-${template.slug}`, kind: "FORM", title: name, description: "", status: "IN_PROGRESS", progress: formProgress("IN_PROGRESS", document, values), assignedToName: "", dueDate: "", totalDurationSec: 0, attachments: [],
      data: { kind: "FORM", details: { templateName: name, templateVersion: 1, document, values } } }],
  });
}
