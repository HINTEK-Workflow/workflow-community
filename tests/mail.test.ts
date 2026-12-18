import { test } from "node:test";
import assert from "node:assert/strict";
import nodemailer from "nodemailer";
import { deliverSystemEmail, HELD_MAIL } from "../lib/mail/mailer";
import { deliverableRecipients, mailAddressOf, neverMailed } from "../lib/mail/delivery-guard";
import { buildOrganizationInvitationEmail, invitationSubject, invitationTarget } from "../lib/mail/templates";
import { invitationActiveKey } from "../lib/auth/invitations";
test("mail transport composes one recipient and preserves Swedish content without delivering mail", async () => {
  const transporter = nodemailer.createTransport({ jsonTransport: true });
  const result = await deliverSystemEmail(transporter, { name: "Workflow", address: "noreply@example.test" }, {
    to: "qa@example.test",
    subject: "KFID · Åäö",
    html: "<p>Kontrollen är färdig.</p>",
    text: "Kontrollen är färdig.",
  });
  const message = JSON.parse(result.message.toString());
  assert.equal(message.to.length, 1);
  assert.equal(message.to[0].address, "qa@example.test");
  assert.equal(message.subject, "KFID · Åäö");
  assert.equal(message.text, "Kontrollen är färdig.");
  assert.equal(message.from.address, "noreply@example.test");
});

test("invitation mail escapes tenant-controlled HTML and active keys normalize email", () => {
  const template = buildOrganizationInvitationEmail({
    name: '<script>alert("name")</script>',
    organizationName: "El & Kraft <AB>",
    inviteUrl: "https://workflow.example.com/invite?token=test&next=1",
    expiresInHours: 72,
  });
  assert.doesNotMatch(template.html, /<script>/);
  assert.match(template.html, /&lt;script&gt;/);
  assert.match(template.html, /El &amp; Kraft &lt;AB&gt;/);
  assert.match(template.html, /token=test&amp;next=1/);
  assert.equal(
    invitationActiveKey("org-1", " Person@Example.COM "),
    "org-1:person@example.com",
  );
});

test("invitation subject names the company once when the installation carries its name", () => {
  assert.equal(invitationSubject("Elfirma", "Workflow"), "Inbjudan till Elfirma i Workflow");
  assert.equal(invitationSubject("Elfirma Resa", "Elfirma Resa"), "Inbjudan till Elfirma Resa");
  assert.equal(invitationSubject("Elfirma Resa", " elfirma resa "), "Inbjudan till Elfirma Resa");
  assert.equal(invitationTarget("Elfirma Resa", "Elfirma Resa"), "Elfirma Resa");
});

// 2026-12-03 (testagenten Dot): Workflow never sends mail to a made-up address on example.invalid (or anywhere on .invalid).
test("addresses on .invalid are never mailed: the guard", () => {
  for (const address of ["dot@example.invalid", "Dot <DOT@Example.Invalid>", "a@sub.example.invalid", "qa-owner@role-test.invalid", "x@example.invalid."]) assert.equal(neverMailed(address), true, address);
  for (const address of ["a@example.com", "a@invalid.se", "a@notinvalid", "no-at-sign"]) assert.equal(neverMailed(address), false, address);
  assert.equal(mailAddressOf(" Name <A@B.se> "), "a@b.se");
  assert.deepEqual(deliverableRecipients("a@example.invalid", ["b@example.com", "c@example.invalid"]), { to: null, bcc: ["b@example.com"], held: 2 });
});

test("addresses on .invalid are never mailed: nothing reaches the transport, the real copies still go", async () => {
  const transporter = nodemailer.createTransport({ jsonTransport: true });
  let calls = 0;
  const send = transporter.sendMail.bind(transporter);
  transporter.sendMail = ((options: Parameters<typeof send>[0]) => { calls++; return send(options); }) as typeof transporter.sendMail;
  const from = { name: "Workflow", address: "noreply@example.test" };
  const mail = { subject: "Prov", html: "<p>Prov</p>", text: "Prov" };
  assert.equal(await deliverSystemEmail(transporter, from, { ...mail, to: "dot-kund@example.invalid" }), HELD_MAIL);
  assert.equal(await deliverSystemEmail(transporter, from, { ...mail, to: "Dot <dot@EXAMPLE.invalid>", bcc: ["kopia@example.invalid"] }), HELD_MAIL);
  assert.equal(calls, 0, "the mail server is never asked");
  const result = await deliverSystemEmail(transporter, from, { ...mail, to: "dot@example.invalid", bcc: ["real@example.test", "fake@example.invalid"] });
  const message = JSON.parse((result as { message: Buffer }).message.toString());
  assert.equal(calls, 1);
  assert.deepEqual((message.to ?? []).map((entry: { address: string }) => entry.address), [], "the made-up receiver is taken out");
  assert.deepEqual(message.bcc.map((entry: { address: string }) => entry.address), ["real@example.test"]);
});
