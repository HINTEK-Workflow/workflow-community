import nodemailer from "nodemailer";
import { checkedHost, type HostResolver } from "@/lib/integrations/engine/address";
import { mailConfig } from "@/lib/mail/settings-server";
import type { MailConfig } from "@/lib/mail/settings";
import { deliverableRecipients } from "@/lib/mail/delivery-guard";

declare global {
  var workflowTransporter: { key: string; transporter: ReturnType<typeof nodemailer.createTransport> } | undefined;
}

/**
 * SMTP-serverns adress (flytt M2, Integrationsmotorn Del 2, 2026-12-20): the mail server's host goes through the engine's address
 * check (lib/integrations/engine/address.ts) – when the E-post page saves it, and again here before a connection is made. The
 * name is resolved and every address it gives is checked against the engine's lists.
 *
 * - The local network is allowed: the mail server is the installation's own choice (the superadmin's page or the server's .env),
 *   and an installation's own relay often stands on its own network or on the same machine (Community, the QA instances).
 * - Link-local addresses, the cloud metadata address, multicast and reserved ranges are refused always: no mail server is there,
 *   and they are what a server must never be made to talk to.
 * - A name that cannot be resolved here is left to the mail client, which reports it as before.
 *
 * The check is made before the connection, not inside it: the mail client resolves the name itself and tries every address in
 * turn, which this must not take away from the delivery of mail. The answer is remembered for a few minutes per host.
 */
export class SmtpAddressError extends Error {
  constructor(message: string) { super(message); this.name = "SmtpAddressError"; }
}
const SMTP_CHECK_MS = 5 * 60_000;
const checkedSmtp = new Map<string, { at: number; problem: string | null }>();

/** Why the SMTP server's address may not be used, or null. `fresh`: asked anew (when the settings are saved). */
export async function smtpHostProblem(host: string, options: { fresh?: boolean; resolver?: HostResolver; now?: () => number } = {}): Promise<string | null> {
  const name = host.trim().toLowerCase();
  if (!name) return null;
  const now = (options.now ?? Date.now)();
  const known = checkedSmtp.get(name);
  if (!options.fresh && !options.resolver && known && now - known.at < SMTP_CHECK_MS) return known.problem;
  const checked = await checkedHost(name, { allowLocal: true }, options.resolver);
  const problem = checked.ok || checked.reason === "dns" ? null : checked.problem.replace(/^Servern/, "E-postservern");
  if (!options.resolver) { if (checkedSmtp.size > 50) checkedSmtp.clear(); checkedSmtp.set(name, { at: now, problem }); }
  return problem;
}

type SmtpTimeouts = { connectionTimeout: number; greetingTimeout: number; socketTimeout: number };
/**
 * A transporter for an SMTP setting, after the address check above. Every place that connects to the mail server makes its
 * transporter here (the system mail, the test mail and Kontrollera), so the check cannot be passed by.
 */
export async function smtpTransporter(transport: MailConfig["transport"], timeouts: SmtpTimeouts = { connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 }) {
  const problem = await smtpHostProblem(transport.host);
  if (problem) throw new SmtpAddressError(problem);
  return nodemailer.createTransport({
    host: transport.host,
    port: transport.port,
    secure: transport.secure,
    auth: transport.user ? { user: transport.user, pass: transport.password } : undefined,
    ...timeouts,
  });
}

// One transporter per SMTP setting: a change on the E-post page takes effect at the next mail without a restart.
async function transporterFor(transport: MailConfig["transport"]) {
  // Asked every time (the answer is remembered for a few minutes): an address that turns inward stops the next mail.
  const problem = await smtpHostProblem(transport.host);
  if (problem) throw new SmtpAddressError(problem);
  const key = JSON.stringify(transport);
  if (global.workflowTransporter?.key !== key) global.workflowTransporter = { key, transporter: await smtpTransporter(transport) };
  return global.workflowTransporter.transporter;
}

type SystemEmail = { to: string; bcc?: string[]; subject: string; html: string; text: string; attachments?: { filename: string; content: Buffer; contentType: string }[]; headers?: Record<string, string>;
  /** Where an answer goes when it is not to the sender (Kontakta oss, 2026-12-13): one checked address, never a name. */
  replyTo?: string };

/** Sends with the settings that apply now (E-post in the app, otherwise .env). */
export async function sendSystemEmail(input: SystemEmail) {
  const config = await mailConfig();
  return deliverSystemEmail(await transporterFor(config.transport), config.from, input);
}

/** A mail held back because every recipient was a made-up address (lib/mail/delivery-guard.ts); nothing was sent. */
export const HELD_MAIL = Object.freeze({ held: true as const, accepted: [] as string[], rejected: [] as string[], messageId: "" });

/**
 * Every mail Workflow sends goes through here. Addresses on .invalid (example.invalid and the like, 2026-12-03) are
 * taken out first; when no recipient is left nothing is sent and HELD_MAIL is returned, so the caller goes on as after a send.
 */
export async function deliverSystemEmail(transporter: ReturnType<typeof nodemailer.createTransport>, from: MailConfig["from"], input: SystemEmail) {
  const recipients = deliverableRecipients(input.to, input.bcc);
  if (!recipients.to && !recipients.bcc.length) {
    console.info("mail: held back, every recipient is on .invalid; nothing was sent");
    return HELD_MAIL;
  }
  return transporter.sendMail({
    from: { name: from.name, address: from.address },
    to: recipients.to ?? undefined,
    bcc: input.bcc ? recipients.bcc : undefined,
    subject: input.subject,
    html: input.html,
    text: input.text,
    attachments: input.attachments,
    headers: input.headers,
    ...(input.replyTo ? { replyTo: input.replyTo } : {}),
  });
}
