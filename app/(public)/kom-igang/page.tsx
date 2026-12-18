import { sectionMetadata, sectionPage } from "@/lib/public-section";

export const dynamic = "force-dynamic";

/** Kom igång (2026-12-13): the landing page's parts on a page of their own (lib/public-section.ts). */
export const generateMetadata = () => sectionMetadata("kom-igang");
export default function Page() {
  return sectionPage("kom-igang");
}
