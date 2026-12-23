// Flytt M2 (Integrationsmotorn Del 2, 2026-12-20): the SFTP host and the SMTP server go through the engine's own address
// check – the name resolved on the server, every address it gives checked against the same lists as the engine's calls. Before
// this the SFTP host was checked only as text when it was saved, so a name that pointed inward passed, and the SMTP server was not
// checked at all. Everything here uses a stand-in resolver: no DNS question and no connection is made.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { checkedHost, type HostResolver } from "../lib/integrations/engine/address";
import { isBlockedHost, sftpAddress, sftpHostProblem } from "../lib/payroll/transport";
import { addressProblem } from "../lib/website/net";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const code = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const names: Record<string, string[]> = {
  "sftp.example.se": ["93.184.216.34"], "both.example.se": ["2606:2800:220:1:248:1893:25c8:1946", "93.184.216.34"],
  "inward.example.se": ["10.20.30.40"], "mixed.example.se": ["93.184.216.34", "192.168.1.7"], "meta.example.se": ["169.254.169.254"],
  "loop.example.se": ["127.0.0.1"], "v6inward.example.se": ["fd00::12"], "mapped.example.se": ["::ffff:10.0.0.9"], "relay.lan": ["192.168.10.25"],
  "localhost": ["127.0.0.1"], "mailpit": ["172.18.0.5"],
};
const asked: string[] = [];
const resolver: HostResolver = async (hostname) => {
  asked.push(hostname);
  const found = names[hostname];
  if (!found) throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
  return found.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
};
const publicOnly = { allowLocal: false };
const withLocal = { allowLocal: true };

test("the engine's address check for a host: the name is resolved and EVERY address it gives is checked", async () => {
  assert.deepEqual(await checkedHost("sftp.example.se", publicOnly, resolver), { ok: true, address: "93.184.216.34", family: 4, addresses: ["93.184.216.34"] });
  const both = await checkedHost("both.example.se", publicOnly, resolver);
  assert.ok(both.ok && both.address === "93.184.216.34" && both.addresses.length === 2, "IPv4 first when the name has both");
  // The gap that is closed: a NAME that points inward. The text rule alone let these pass.
  for (const host of ["inward.example.se", "mixed.example.se", "meta.example.se", "loop.example.se", "v6inward.example.se", "mapped.example.se"]) {
    assert.equal(isBlockedHost(host), false, `${host}: the old text rule saw nothing wrong`);
    const checked = await checkedHost(host, publicOnly, resolver);
    assert.ok(!checked.ok && checked.reason === "blocked", `${host}: refused once its addresses are known`);
    assert.match(checked.problem, /^Servern pekar på/);
  }
  // Addresses written out, in every form, without a question to DNS.
  asked.length = 0;
  for (const host of ["127.0.0.1", "10.0.0.1", "192.168.1.1", "172.20.0.1", "100.64.0.1", "169.254.169.254", "0.0.0.0", "224.0.0.1", "::1", "[::1]", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "64:ff9b::a00:1"])
    assert.equal((await checkedHost(host, publicOnly, resolver)).ok, false, host);
  assert.equal((await checkedHost("195.67.1.10", publicOnly, resolver)).ok, true);
  assert.deepEqual(asked, [], "an address is never looked up");
  // Names that are inner by their form, and what is no name at all.
  for (const host of ["localhost", "db.internal", "printer.local", "nas.home.arpa", "intranet", "", "bad host", "a/b", "user@host.se", "host.se:22", "x".repeat(300)])
    assert.equal((await checkedHost(host, publicOnly, resolver)).ok, false, JSON.stringify(host));
  // A name that cannot be resolved is told apart from one that must not be reached.
  assert.deepEqual(await checkedHost("unknown.example.se", publicOnly, resolver), { ok: false, reason: "dns", problem: "Serverns namn kunde inte slås upp." });
  // The same lists as the engine's calls: one rule, not a list of its own.
  assert.match(code("lib/integrations/engine/address.ts"), /addressProblem\(entry\.address, policy\)/);
  assert.ok(addressProblem("10.0.0.1", publicOnly) && !addressProblem("10.0.0.1", withLocal) && addressProblem("169.254.169.254", withLocal));
});

test("SFTP: the company's own host is public only – when it is saved, and again as the one address a client may connect to", async () => {
  assert.equal(await sftpHostProblem("", resolver), null, "no host, nothing to check");
  assert.equal(await sftpHostProblem("sftp.example.se", resolver), null);
  assert.match(await sftpHostProblem("inward.example.se", resolver) ?? "", /intern adress/);
  assert.match(await sftpHostProblem("meta.example.se", resolver) ?? "", /inte får nås/);
  assert.equal(await sftpHostProblem("unknown.example.se", resolver), null, "a name that cannot be resolved now is decided at the connection");
  // At the connection: the checked address, never the name again.
  assert.deepEqual(await sftpAddress({ host: "sftp.example.se", port: 22 }, resolver), { address: "93.184.216.34", family: 4, port: 22 });
  for (const host of ["inward.example.se", "mixed.example.se", "relay.lan", "unknown.example.se", "10.0.0.5"]) await assert.rejects(sftpAddress({ host, port: 22 }, resolver), host);
  // The settings are saved through it, after the schema's own text rule.
  assert.match(code("lib/payroll/server.ts"), /const input = payrollSettingsSchema\.parse\(raw\);\s*const hostProblem = await sftpHostProblem\(input\.sftp\.host\);\s*if \(hostProblem\) throw new ApiError\(400/);
  assert.match(code("lib/payroll/transport.ts"), /checkedHost\(settings\.host, \{ allowLocal: false \}, resolver\)/, "never the installation's local setting: the host is a company's own text");
});

test("SMTP: the mail server through the same check – the installation's own network allowed, link-local and metadata never", async () => {
  process.env.DATABASE_URL ??= "postgresql://unused:unused@127.0.0.1:1/kfid_v3_test";
  const { smtpHostProblem, smtpTransporter, SmtpAddressError } = await import("../lib/mail/mailer");
  for (const host of ["sftp.example.se", "relay.lan", "localhost", "mailpit", "inward.example.se", "127.0.0.1", "192.168.10.25", "10.20.30.41"])
    assert.equal(await smtpHostProblem(host, { resolver }), null, `${host}: the installation's own mail server may stand on its own network`);
  for (const host of ["meta.example.se", "169.254.169.254", "fe80::1", "224.0.0.5", "0.0.0.0"])
    assert.match(await smtpHostProblem(host, { resolver }) ?? "", /^E-postservern pekar på en adress som inte får nås/, host);
  assert.equal(await smtpHostProblem("unknown.example.se", { resolver }), null, "left to the mail client, which reports it as before");
  assert.equal(await smtpHostProblem("", { resolver }), null);
  await assert.rejects(smtpTransporter({ host: "169.254.169.254", port: 25, secure: false, user: "", password: "" }), (error: unknown) => error instanceof SmtpAddressError, "no transporter is made for such an address");
  const made = await smtpTransporter({ host: "127.0.0.1", port: 1025, secure: false, user: "", password: "" });
  assert.equal((made.options as { host?: string }).host, "127.0.0.1", "the mail client still gets the name or address as it was typed, and resolves it itself");
  made.close();

  // One place makes every SMTP connection, so the check cannot be passed by: no other file in the app creates an SMTP transporter.
  const makers: string[] = [];
  const walk = (dir: string) => { for (const name of readdirSync(join(root, dir))) { if (name === "node_modules" || name.startsWith(".")) continue; const path = `${dir}/${name}`; if (statSync(join(root, path)).isDirectory()) walk(path); else if (/\.tsx?$/.test(name) && /nodemailer\.createTransport\(/.test(code(path))) makers.push(path); } };
  for (const dir of ["lib", "app", "features", "ee", "scripts"]) if (existsSync(join(root, dir))) walk(dir);
  assert.deepEqual(makers, ["lib/mail/mailer.ts"]);
  const mailer = code("lib/mail/mailer.ts");
  assert.equal(mailer.match(/nodemailer\.createTransport\(/g)?.length, 1);
  assert.match(mailer, /export async function smtpTransporter\([\s\S]*?const problem = await smtpHostProblem\(transport\.host\);\s*if \(problem\) throw new SmtpAddressError\(problem\);\s*return nodemailer\.createTransport\(/);
  assert.match(mailer, /async function transporterFor\([\s\S]*?const problem = await smtpHostProblem\(transport\.host\);\s*if \(problem\) throw new SmtpAddressError\(problem\);/, "asked again before every mail, not only when the transporter is first made");
  assert.match(mailer, /checkedHost\(name, \{ allowLocal: true \}, options\.resolver\)/);
  // A typed server is checked before it is saved; the test mail and Kontrollera connect through the same place.
  const route = code("app/api/superadmin/mail-settings/route.ts");
  assert.match(route, /const hostProblem = typedHost \? await smtpHostProblem\(typedHost, \{ fresh: true \}\) : null;\s*if \(hostProblem\) throw new ApiError\(400, hostProblem\);\s*try \{\s*await saveMailSettings\(parsed, actor\);/);
  assert.match(route, /transporter = await smtpTransporter\(config\.transport\)/);
  assert.match(code("lib/api-handlers/integration-keys.ts"), /transporter = await smtpTransporter\(transport, \{ connectionTimeout: 5000/);
});
