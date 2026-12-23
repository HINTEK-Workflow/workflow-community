import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { isIP } from "node:net";
import { addressProblem, type NetPolicy } from "@/lib/website/net";

/**
 * Motorns adresskontroll för värdar som inte nås över https (flytt M2, Integrationsmotorn Del 2, 2026-12-20): an SFTP server
 * and the SMTP server are a host and a port, not a web address, so the guard of lib/website/net.ts (which is built into an https
 * request) cannot carry them. This is the same rule for them: the name is resolved HERE, every address it gives is checked against
 * the same lists as the engine's calls (private, loopback, link-local and the cloud metadata address, CGNAT, multicast, reserved,
 * and their IPv6 forms), and the answer is the checked address – the one to connect to, so a name that changes between the check
 * and the connection (DNS rebinding) cannot lead anywhere else.
 *
 * Before this the SFTP host was only checked as text when it was saved (lib/payroll/sftp-settings.ts, isBlockedHost): a name that
 * pointed inward passed. The text rule stays as the page's first check; this is the server's.
 *
 * `policy.allowLocal`: an installation's own service on its own network (its mail server) may be reached; link-local, multicast,
 * reserved and the metadata addresses are refused also then. A company's own text (an SFTP host) is always checked without it.
 */
export type HostCheck =
  | { ok: true; address: string; family: 4 | 6; addresses: string[] }
  /** `blocked`: the host must not be reached. `dns`: the name could not be resolved here (nothing is known about it). */
  | { ok: false; reason: "blocked" | "dns"; problem: string };
export type HostResolver = (hostname: string) => Promise<LookupAddress[]>;

const systemResolver: HostResolver = (hostname) => new Promise((resolve, reject) => dnsLookup(hostname, { all: true, verbatim: true }, (error, addresses) => (error ? reject(error) : resolve(addresses))));
const INNER_NAME = /(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/i;
const NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;
const said = (problem: string) => problem.replace(/^Webbplatsen pekar/, "Servern pekar").replace(/Bara publika webbplatser kan kopplas\./, "Bara publika servrar kan användas.");
const blocked = (problem: string): HostCheck => ({ ok: false, reason: "blocked", problem: said(problem) });

/** Resolves a host and checks every address it gives. Never throws. */
export async function checkedHost(host: string, policy: NetPolicy, resolver: HostResolver = systemResolver): Promise<HostCheck> {
  const name = host.trim().replace(/^\[|\]$/g, "");
  if (!name) return blocked("Servern saknar namn.");
  if (isIP(name)) {
    const problem = addressProblem(name, policy);
    return problem ? blocked(problem) : { ok: true, address: name, family: isIP(name) as 4 | 6, addresses: [name] };
  }
  if (name.length > 253 || !NAME.test(name)) return blocked("Serverns namn är inte giltigt.");
  if (!policy.allowLocal && (INNER_NAME.test(name) || !name.includes("."))) return blocked("Servern pekar på en intern adress. Bara publika servrar kan användas.");
  let addresses: LookupAddress[];
  try { addresses = await resolver(name); } catch { return { ok: false, reason: "dns", problem: "Serverns namn kunde inte slås upp." }; }
  if (!addresses.length) return { ok: false, reason: "dns", problem: "Serverns namn kunde inte slås upp." };
  for (const entry of addresses) {
    const problem = addressProblem(entry.address, policy);
    // One inner address among several is enough: the name is not trusted.
    if (problem) return blocked(problem);
  }
  // IPv4 first when the name has both: the same order most mail and file servers are reached in.
  const first = addresses.find((entry) => entry.family === 4) ?? addresses[0]!;
  return { ok: true, address: first.address, family: first.family === 6 ? 6 : 4, addresses: addresses.map((entry) => entry.address) };
}
