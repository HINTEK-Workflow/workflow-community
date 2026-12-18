import { sectionMetadata, sectionPage } from "@/lib/public-section";

export const dynamic = "force-dynamic";

/** Planer (2026-12-13): the landing page's parts on a page of their own (lib/public-section.ts). */
export const generateMetadata = () => sectionMetadata("planer");
export default function Page() {
  return sectionPage("planer");
}
