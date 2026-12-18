import assert from "node:assert/strict";
import test from "node:test";
import Module from "node:module";

// Radering av data (2026-12-02): the address Meta's guide shows is the landing editor's page radera-data, on the public site when the
// installation has one, else on the app's own address; without the landing pages (Community) there is none.
const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolve = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? "node:util" : resolve.call(this, request, ...rest);
};

test("the data deletion address follows the public site and is absent without the landing pages", async () => {
  const { dataDeletionUrl, DATA_DELETION_PATH } = await import("../lib/meta/server");
  const { publicInstance } = await import("../lib/instance");
  assert.equal(DATA_DELETION_PATH, "/funktioner/radera-data");
  const base = publicInstance({ APP_URL: "https://app.example.se" });
  const withLanding = (site: string) => ({ ...base, publicSiteUrl: site, features: { ...base.features, landingEditor: true } });
  assert.equal(dataDeletionUrl(withLanding("https://example.se"), "https://app.example.se"), "https://example.se/funktioner/radera-data");
  assert.equal(dataDeletionUrl(withLanding(""), "https://app.example.se/"), "https://app.example.se/funktioner/radera-data");
  assert.equal(dataDeletionUrl({ ...base, features: { ...base.features, landingEditor: false } }, "https://app.example.se"), null);
});
