import nodemailer from "nodemailer";
import { mailConfig } from "@/lib/mail/settings-server";
import type { MailConfig } from "@/lib/mail/settings";
import { deliverableRecipients } from "@/lib/mail/delivery-guard";

declare global {
  var workflowTransporter: { key: string; transporter: ReturnType<typeof nodemailer.createTransport> } | undefined;
}

// One transporter per SMTP setting: a change on the E-post page takes effect at the next mail without a restart.
function transporterFor(transport: MailConfig["transport"]) {
  const key = JSON.stringify(transport);
  if (global.workflowTransporter?.key !== key) {
    global.workflowTransporter = {
      key,
      transporter: nodemailer.createTransport({
        host: transport.host,
        port: transport.port,
        secure: transport.secure,
        auth: transport.user ? { user: transport.user, pass: transport.password } : undefined,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 20000,
      }),
    };
  }
  return global.workflowTransporter.transporter;
}

type SystemEmail = { to: string; bcc?: string[]; subject: string; html: string; text: string; attachments?: { filename: string; content: Buffer; contentType: string }[]; headers?: Record<string, string>;
  /** Where an answer goes when it is not to the sender (Kontakta oss, 2026-12-13): one checked address, never a name. */
  replyTo?: string };

/** Sends with the settings that apply now (E-post in the app, otherwise .env). */
export async function sendSystemEmail(input: SystemEmail) {
  const config = await mailConfig();
  return deliverSystemEmail(transporterFor(config.transport), config.from, input);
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
