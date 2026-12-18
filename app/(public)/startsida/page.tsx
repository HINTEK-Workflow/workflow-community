import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { publicSite, siteOfHost } from "@/lib/public-site";
import { publicStart, publicStartPageMetadata } from "@/lib/public-start";

export const dynamic = "force-dynamic";

/** The public site, when the request came to it; the app's own address has no page here. */
async function siteHere() {
  const site = publicSite();
  return site && siteOfHost((await headers()).get("host"), site) === "public" ? site : null;
}

export async function generateMetadata() {
  return (await siteHere()) ? publicStartPageMetadata() : {};
}

/** The public start page without the app's code (2026-12-13): proxy.ts shows it at "/" on the public site (PUBLIC_START_ROUTE). */
export default async function PublicStartPage() {
  const site = await siteHere();
  if (!site) notFound();
  return publicStart(site);
}
