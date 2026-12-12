import { formProgress, initialFormValues } from "./form-document";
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
export async function templateBlankPdf(template: BankTemplate, input: { company: string; fontBytes: ReportFontBytes; createdAt?: Date }): Promise<Uint8Array> {
  const document = template.form.document;
  const values = initialFormValues(document);
  const name = formDisplayName(template.form.meta);
  return createWorkflowPdfReport({
    company: input.company, mark: TEMPLATE_PDF_MARK, fontBytes: input.fontBytes, options: defaultWorkflowReportOptions, blank: true, createdAt: input.createdAt,
    tasks: [{ id: `mall-${template.slug}`, kind: "FORM", title: name, description: "", status: "IN_PROGRESS", progress: formProgress("IN_PROGRESS", document, values), assignedToName: "", dueDate: "", totalDurationSec: 0, attachments: [],
      data: { kind: "FORM", details: { templateName: name, templateVersion: 1, document, values } } }],
  });
}
