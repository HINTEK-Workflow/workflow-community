import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { HINTEK_COLORS } from "../lib/hintek-colors";
import { DEFAULT_REPORT_BRANDING } from "../lib/kfid/report-branding";
import { renderBaseTemplate } from "../lib/mail/templates";
import { brandColour } from "../lib/meta/image";

// Workflows färgregel (2026-12-05): one set of brand colours, as CSS tokens in app/globals.css and as constants in
// lib/hintek-colors.ts for PDF, e-mail, the link picture and the post pictures. Every button is klarblå, mellanblå only a
// gradient's top and the menu's chosen row, and the database's report colours start where the code's do.

const css = readFileSync("app/globals.css", "utf8");
const rootBlock = css.slice(css.indexOf(":root {"), css.indexOf("\n}", css.indexOf(":root {")));
const token = (name: string) => new RegExp(`${name}:\\s*(#[0-9a-f]{6});`, "i").exec(rootBlock)?.[1]?.toUpperCase();

test("the CSS tokens and the constants are the same colours", () => {
  for (const [name, value] of [
    ["--hintek-navy", HINTEK_COLORS.navy], ["--hintek-navy-mid", HINTEK_COLORS.navyMid], ["--hintek-action", HINTEK_COLORS.action],
    ["--hintek-action-hover", HINTEK_COLORS.actionHover], ["--hintek-link", HINTEK_COLORS.link], ["--hintek-link-hover", HINTEK_COLORS.linkHover],
    ["--hintek-light", HINTEK_COLORS.light], ["--hintek-light-on-navy", HINTEK_COLORS.lightOnNavy], ["--hintek-yellow", HINTEK_COLORS.yellow],
    ["--hintek-text", HINTEK_COLORS.text], ["--hintek-on-navy-muted", HINTEK_COLORS.onNavyMuted],
  ] as const) assert.equal(token(name), value, name);
  const light = css.slice(css.indexOf(':root:not([data-theme="dark"]) {'));
  assert.equal(/--primary:\s*(#[0-9a-f]{6});/i.exec(light)?.[1]?.toUpperCase(), HINTEK_COLORS.action, "Light's buttons are klarblå");
  assert.equal(/--primary-hover:\s*(#[0-9a-f]{6});/i.exec(light)?.[1]?.toUpperCase(), HINTEK_COLORS.actionHover);
});

test("the navy is written once in the CSS, and no button is mellanblå", () => {
  const navyOutsideToken = css.split("\n").filter((line) => /#113351/i.test(line) && !/--hintek-navy:/.test(line));
  assert.deepEqual(navyOutsideToken, [], "#113351 is read from --hintek-navy");
  // The dead theme values in :root that Light and Dark always override are gone (2026-12-05).
  for (const name of ["--primary", "--primary-hover", "--secondary", "--accent", "--ring", "--selection", "--hintek-brand-start", "--workflow-notice"])
    assert.doesNotMatch(rootBlock, new RegExp(`\\n\\s*${name}:`), name);
  for (const dead of ["#174c72", "#103b5b", "#2e7eaa", "#123f60", "#e8f2f8", "#dcecf5", "#c8e3f1", "#23364f", "#eaf2fb"])
    assert.equal(css.toLowerCase().split(dead).length - 1, dead === "#174c72" ? 2 : 0, dead);
  // Prova demon (the light bar's and the menu's button) in the page's own button colour.
  assert.match(css, /\.landing-sub-button \{[^}]*border: 1px solid var\(--primary\);[^}]*background: var\(--primary\);/);
  assert.match(css, /\.landing-sub-button:hover \{ background: var\(--primary-hover\); border-color: var\(--primary-hover\); \}/);
  assert.match(css, /\.landing-menu-cta \{[^}]*background: var\(--primary\);/);
  assert.match(css, /\.landing-menu-cta:hover \{ background: var\(--primary-hover\); \}/);
  assert.match(css, /\.workspace-menu-item-active \{ background: var\(--hintek-navy-mid\);/);
});

test("the report colours: the code, the database's defaults and the migration agree", () => {
  assert.deepEqual(DEFAULT_REPORT_BRANDING, { primary: "#113351", accent: "#0B65C2", soft: "#E9EFF5" });
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  assert.match(schema, /reportPrimary\s+String\s+@default\("#113351"\)/);
  assert.match(schema, /reportAccent\s+String\s+@default\("#0B65C2"\)/);
  assert.match(schema, /reportSoft\s+String\s+@default\("#E9EFF5"\)/);
  const migration = readFileSync("prisma/migrations/20261205140000_hintek_report_colours/migration.sql", "utf8");
  assert.match(migration, /SET DEFAULT '#113351'/);
  // Only a company with exactly the old three defaults is moved; anything chosen stays.
  assert.match(migration, /WHERE upper\("reportPrimary"\) = '#174C72' AND upper\("reportAccent"\) = '#2E7EAA' AND upper\("reportSoft"\) = '#EDF5F9';/);
  assert.match(readFileSync("lib/auth/registration.ts", "utf8"), /reportPrimary: DEFAULT_REPORT_BRANDING\.primary, reportAccent: DEFAULT_REPORT_BRANDING\.accent, reportSoft: DEFAULT_REPORT_BRANDING\.soft/);
});

test("e-mail, post pictures and the map's pin use the shared colours", () => {
  const { html } = renderBaseTemplate({ heading: "Rubrik", intro: "Intro", actionLabel: "Öppna", actionUrl: "https://example.com/a", outro: "Slut", expiresText: "Gäller en dag." });
  assert.ok(html.includes(`background:${HINTEK_COLORS.action};color:#ffffff`), "the button is klarblå");
  assert.ok(html.includes(`color:${HINTEK_COLORS.text};`), "the text");
  assert.doesNotMatch(html, /#135bec|#172033/i);
  assert.doesNotMatch(readFileSync("lib/mail/mailing-document.ts", "utf8"), /#135bec|#172033|#eef4ff|#f3f7ff/i);
  assert.equal(brandColour(null), HINTEK_COLORS.navy, "a post picture without the company's colour");
  assert.doesNotMatch(readFileSync("features/workflow/map-view.tsx", "utf8"), /#2f7fd1/i);
  if (existsSync("ee/landing/ui/landing-chrome.tsx"))
    for (const file of ["ee/landing/ui/landing-chrome.tsx", "ee/landing/ui/landing-map.tsx", "ee/landing/ui/landing-page.tsx", "ee/landing/ui/newsletter-signup.tsx"])
      assert.doesNotMatch(readFileSync(file, "utf8"), /#113351/i, file);
});
