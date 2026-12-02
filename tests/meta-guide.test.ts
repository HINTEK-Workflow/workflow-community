import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MetaConnectSteps, META_DEVELOPERS_URL, SCOPE_LIST } from "../features/meta/meta-card";
import { REQUIRED_SCOPES } from "../lib/meta/graph";

// Så skapar du en egen Meta-app (2026-11-12): the guide in the Meta card's Mer. Meta has no field for the app's mode
// (neither the app's node nor debug_token), so the guide says it in words instead of an automatic check.

test("the guide names exactly the permissions Workflow asks Meta for", () => {
  assert.deepEqual(SCOPE_LIST.split(", "), [...REQUIRED_SCOPES]);
  const html = renderToStaticMarkup(h(MetaConnectSteps));
  for (const scope of REQUIRED_SCOPES) assert.ok(html.includes(scope), scope);
});

test("the guide goes all the way: Business app, basic settings, Live, token, Kontrollera and Testpublicering", () => {
  const html = renderToStaticMarkup(h(MetaConnectSteps));
  assert.match(html, /Så skapar du en egen Meta-app/);
  assert.equal(html.match(/<li>/g)?.length, 8);
  assert.match(html, /Företag \(Business\)[\s\S]*integritetspolicy[\s\S]*Live[\s\S]*utvecklingsläge syns inläggen bara för appens egna användare[\s\S]*Graph API Explorer[\s\S]*appens id[\s\S]*Kontrollera[\s\S]*Testpublicering/);
});

test("the only link is a plain one to Meta's developer site, in a new tab, and nothing of Meta's is loaded", () => {
  const html = renderToStaticMarkup(h(MetaConnectSteps));
  assert.equal(META_DEVELOPERS_URL, "https://developers.facebook.com/");
  const links = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(links, [META_DEVELOPERS_URL]);
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.doesNotMatch(html, /<(img|script|iframe|link)\b/);
});

// Radering av data (2026-12-02): Meta asks for a Data Deletion Instructions URL; the guide shows the public page's address as text
// (never a link that loads anything), says the app's name may not hold Meta's names, and when ads_management and ads_read are needed.
test("the guide gives the address for Meta's Data Deletion Instructions URL, and a general line without one", () => {
  const url = "https://site.example/funktioner/radera-data";
  const html = renderToStaticMarkup(h(MetaConnectSteps, { dataDeletionUrl: url }));
  assert.match(html, /Data Deletion Instructions URL[\s\S]*data-testid="meta-data-deletion-url">https:\/\/site\.example\/funktioner\/radera-data</);
  assert.match(html, /får inte innehålla Facebook, Instagram eller Meta/);
  assert.match(html, /ads_management och ads_read/);
  assert.equal(html.match(/<li>/g)?.length, 8);
  assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]), [META_DEVELOPERS_URL], "the address is text, not a link");
  const without = renderToStaticMarkup(h(MetaConnectSteps, { dataDeletionUrl: null }));
  assert.doesNotMatch(without, /meta-data-deletion-url/);
  assert.match(without, /Data Deletion Instructions URL anger du adressen till en sida som beskriver hur data raderas/);
});
