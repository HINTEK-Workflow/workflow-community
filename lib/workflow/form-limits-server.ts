import { z } from "zod";
import { prisma } from "@/lib/db";
import { formFamily } from "@/lib/kfid/form-server";
import { companyValues } from "@/lib/kfid/company-values-server";
import { formFillLimitFields, type FormDocument, type FormValues } from "./form-document";
import { formLimitObject, limitProfileValueSchema, resolveFormLimits } from "./form-limits";

/**
 * Gränsvärden när protokollet slutförs (#83 B5, 2026-12-19): the limits a completed protocol keeps are the server's, never the
 * browser's. When a protocol is completed the server reads the company's own profiles for the form at the protocol's place
 * (object, then facility), the company's values under Värden och referenser and last the form's own, exactly as the editor
 * does (resolveFormLimits), and replaces whatever `values.limits` the client sent. Empty limit fields are filled from them;
 * a value the person entered stays. Every read is bound to the company. Nothing here is a number of Workflow's own.
 */
export async function serverFormLimits(organizationId: string, input: { templateId: string; facilityId: string | null; document: FormDocument; values: FormValues }): Promise<FormValues> {
  const { document, values } = input;
  if (!document.limits.length) return values;
  const { family } = await formFamily(organizationId, input.templateId);
  const rows = input.facilityId
    ? await prisma.formLimitProfile.findMany({ where: { organizationId, templateId: family, facilityId: input.facilityId }, select: { facilityId: true, objectName: true, values: true }, take: 500 })
    : [];
  const profiles = rows.map((row) => ({ facilityId: row.facilityId, objectName: row.objectName, values: z.record(z.string(), limitProfileValueSchema).catch({}).parse(row.values) }));
  const limits = resolveFormLimits(document, profiles, input.facilityId, formLimitObject(document, values), await companyValues(organizationId));
  return { ...values, limits, fields: formFillLimitFields(document, values, limits) };
}
