import { formatSwedish } from "@/lib/swedish-time";
import { neverMailed } from "@/lib/mail/delivery-guard";
import { publicInstance } from "@/lib/instance";
import type { SecurityEventType } from "@/lib/security/security-log-core";

/**
 * Mejl när inloggningen ändras (2026-12-24): the person is told by e-mail when the ways into their own account change, so
 * somebody else's change is noticed. Sent from recordSecurityEvent, so a place that writes the event can never forget the mail.
 * Only the person's own account; key, company and platform events stay in the security log.
 */
const NOTICES: Partial<Record<SecurityEventType, { heading: string; what: string }>> = {
  password_changed: { heading: "Ditt lösenord är ändrat", what: "lösenordet till ditt konto ändrades" },
  two_factor_on: { heading: "Tvåstegsverifiering är påslagen", what: "tvåstegsverifiering slogs på för ditt konto" },
  two_factor_off: { heading: "Tvåstegsverifiering är avstängd", what: "tvåstegsverifiering stängdes av för ditt konto" },
  backup_codes_renewed: { heading: "Du har nya reservkoder", what: "nya reservkoder skapades för ditt konto. De gamla fungerar inte längre" },
  backup_code_used: { heading: "En reservkod har använts", what: "någon loggade in på ditt konto med en reservkod" },
  passkey_added: { heading: "En passkey är tillagd", what: "en passkey lades till på ditt konto" },
  passkey_removed: { heading: "En passkey är borttagen", what: "en passkey togs bort från ditt konto" },
  google_linked: { heading: "Ett Google-konto är kopplat", what: "ett Google-konto kopplades till ditt konto" },
  google_unlinked: { heading: "Ett Google-konto är bortkopplat", what: "ett Google-konto kopplades bort från ditt konto" },
  microsoft_linked: { heading: "Ett Microsoft-konto är kopplat", what: "ett Microsoft-konto kopplades till ditt konto" },
  microsoft_unlinked: { heading: "Ett Microsoft-konto är bortkopplat", what: "ett Microsoft-konto kopplades bort från ditt konto" },
};

export type SecurityNoticeEvent = { type: SecurityEventType; userId?: string | null; actorId?: string | null; client: string; at: Date };

/** The words of the mail, or null when the event is not one the person is told about. */
export function securityNotice(event: SecurityNoticeEvent, name: string) {
  const notice = NOTICES[event.type];
  if (!notice || !event.userId) return null;
  const byAdmin = Boolean(event.actorId && event.actorId !== event.userId);
  const when = formatSwedish(event.at, { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  // An administrator's browser is not the person's business; their own is what tells them whether it was they.
  const how = byAdmin ? " En administratör i ditt företag gjorde ändringen." : event.client ? ` Det gjordes från ${event.client}.` : "";
  return {
    subject: `${notice.heading} – ${publicInstance().name}`,
    heading: notice.heading,
    intro: `Hej ${name}, ${notice.what}. Tid: ${when}.${how}`,
    outro: byAdmin
      ? "Fråga administratören om du inte kände till ändringen."
      : "Var det du behöver du inte göra något. Var det inte du ska du välja ett nytt lösenord direkt, då loggas alla ut från ditt konto. Titta sedan igenom Säkerhet i Mina inställningar.",
  };
}

type Send = (mail: { to: string; subject: string; html: string; text: string }) => Promise<unknown>;

/** Sends the mail when the event asks for one. Never throws: a mail server that is down must not stop the change or the sign-in. */
export async function sendSecurityNotice(event: SecurityNoticeEvent, send?: Send): Promise<boolean> {
  if (!event.userId || !NOTICES[event.type]) return false;
  try {
    // Read here and not above: the mailer reads the central keys, which write to the security log themselves.
    const [{ prisma }, { absoluteUrl }, { renderBaseTemplate }] = await Promise.all([import("@/lib/db"), import("@/lib/env"), import("@/lib/mail/templates")]);
    const user = await prisma.user.findUnique({ where: { id: event.userId }, select: { email: true, name: true, isActive: true } });
    if (!user?.isActive || (!send && neverMailed(user.email))) return false;
    const words = securityNotice(event, user.name?.trim() || user.email);
    if (!words) return false;
    const { html, text } = renderBaseTemplate({
      heading: words.heading, intro: words.intro, outro: words.outro,
      actionLabel: "Välj nytt lösenord", actionUrl: absoluteUrl("/forgot-password"),
      expiresText: "Du får mejlet eftersom det gäller inloggningen till ditt konto. Det går inte att stänga av.",
    });
    await (send ?? (await import("@/lib/mail/mailer")).sendSystemEmail)({ to: user.email, subject: words.subject, html, text });
    return true;
  } catch (error) {
    console.warn(`Security notice could not be sent (${event.type}, ${error instanceof Error ? error.name : "Unknown"}).`);
    return false;
  }
}
