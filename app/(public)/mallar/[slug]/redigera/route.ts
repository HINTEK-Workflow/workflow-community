import { formerTemplateEditorRedirect } from "@/lib/former-pages";

export const dynamic = "force-dynamic";

/** The public template editor is gone (2026-12-24): the old address answers 301 to the template's page (lib/former-pages.ts). */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  return formerTemplateEditorRedirect((await params).slug);
}
