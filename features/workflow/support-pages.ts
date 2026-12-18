import { Archive, BadgeCheck, Bot, Calculator, FilePenLine, Files, Gauge, Megaphone, MessageSquareWarning, Newspaper, Upload, type LucideIcon } from "lucide-react";
import { menuItemAllowed, type MenuAccess } from "@/lib/workflow/menu-items";
import { SUPPORT_VIEWS, type SupportView } from "@/lib/workflow/navigation";

/** Mer's pages: their icons, the ones the person may use (the menu's own rule, display only) and which one an address belongs to. */
export const SUPPORT_ICON: Record<SupportView, LucideIcon> = { report_archive: Archive, self_inspection: BadgeCheck, instruments: Gauge, calculators: Calculator, import: Upload, forms: FilePenLine, web_posts: Megaphone, agents: Bot, news: Newspaper, documents: Files, issues: MessageSquareWarning };

export const supportViewsFor = (access: MenuAccess | null): SupportView[] => SUPPORT_VIEWS.filter((view) => menuItemAllowed(view, access));

/** Webb och inlägg's three tabs have addresses of their own (?view=company_posts, company_website, company_videos). */
const WEB_POSTS_PAGES: readonly string[] = ["company_posts", "company_website", "company_videos"];
export function supportOfView(view: string): SupportView | null {
  if (WEB_POSTS_PAGES.includes(view)) return "web_posts";
  return SUPPORT_VIEWS.find((key) => key === view) ?? null;
}
