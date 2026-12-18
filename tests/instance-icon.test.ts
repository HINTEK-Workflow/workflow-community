import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import sharp from "sharp";
import { EE_PRESENT } from "@ee/present";
import { publicInstance } from "../lib/instance";
import { INSTANCE_DEFAULTS } from "../lib/instance-defaults";
import { ICON_SIZES, IconError, builtInIconUrls, iconOfSize, normalizeIcon, ownIconUrls } from "../lib/instance-icon";

// Appikonen (2026-11-10, val D): Community has a neutral icon and its superadmin may upload the installation's own;
// Workflow's installation keeps Workflow's icons.

test("the built-in icons are the installation's defaults, and every one of them is a file", () => {
  const icons = builtInIconUrls();
  assert.deepEqual(Object.keys(icons).sort(), [...ICON_SIZES].sort());
  for (const url of Object.values(icons)) assert.ok(existsSync(`public${url.replace(/\?.*$/, "")}`), url);
  if (existsSync("community/instance-defaults.ts")) {
    assert.match(INSTANCE_DEFAULTS.icons["192"], /hintek-workflow-192\.png/, "Workflow's installation keeps Workflow's icon");
    const community = readFileSync("community/instance-defaults.ts", "utf8");
    assert.doesNotMatch(community, /hintek-workflow-/, "Community's defaults name no Workflow icon");
    for (const size of ["32", "192", "512", "maskable-512", "apple-180", "badge-96"]) assert.ok(existsSync(`public/icons/workflow-${size}.png`), size);
  }
});

// The W icon (2026-12-05): white on Workflow mörkblå #113351. The tab and home screen icons have transparent rounded corners, the
// maskable and Apple ones are full squares, the notice badge is the white sign on transparent, and favicon.ico holds 16, 32 and 48.
test("the built-in icon files have their sizes, shapes and Workflow mörkblå", async () => {
  const pixel = async (file: string, x: number, y: number) => {
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const at = (y * info.width + x) * 4;
    return { width: info.width, rgba: [data[at], data[at + 1], data[at + 2], data[at + 3]] };
  };
  const urls = builtInIconUrls();
  for (const [size, pixels, cornerAlpha] of [["32", 32, 0], ["192", 192, 0], ["512", 512, 0], ["maskable", 512, 255], ["apple", 180, 255]] as const) {
    const file = `public${urls[size].replace(/\?.*$/, "")}`;
    const corner = await pixel(file, 0, 0);
    assert.equal(corner.width, pixels, size);
    assert.equal(corner.rgba[3], cornerAlpha, `${size}: the corner`);
    if (!EE_PRESENT) continue;
    // Workflow's own: the edge's middle is the navy.
    const edge = await pixel(file, Math.floor(pixels / 2), 1);
    assert.deepEqual(edge.rgba, [0x11, 0x33, 0x51, 255], `${size}: Workflow mörkblå`);
  }
  // The installation's own badge sits beside its 192 px icon; Community's neutral one is always there.
  const ownBadge = `public${urls["192"].replace(/\?.*$/, "").replace("-192.png", "-badge-96.png")}`;
  for (const badge of new Set(["public/icons/workflow-badge-96.png", ownBadge])) {
    const corner = await pixel(badge, 0, 0);
    assert.deepEqual([corner.width, corner.rgba[3]], [96, 0], badge);
  }
  assert.match(readFileSync("public/sw.js", "utf8"), /badge:'\/icons\/(hintek-)?workflow-badge-96\.png\?v=\d+'/);
  const ico = readFileSync("public/favicon.ico");
  assert.deepEqual([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)], [0, 1, 3], "an icon file with three pictures");
  assert.deepEqual([0, 1, 2].map((index) => ico[6 + 16 * index]), [16, 32, 48]);
  if (existsSync("community/export.mjs")) {
    // Community gets its own neutral favicon.ico in place of Workflow's (community/overlay replaces the tracked file).
    assert.ok(existsSync("community/overlay/public/favicon.ico"));
    assert.notDeepEqual(readFileSync("community/overlay/public/favicon.ico"), ico);
  }
});

test("only Community may have its own icon, unless Workflow's installation asks for it", () => {
  assert.equal(publicInstance({}).features.ownIcon, !EE_PRESENT);
  assert.equal(publicInstance({ INSTANCE_OWN_ICON: "true" }).features.ownIcon, true);
});

test("the page links the own icon by its version, so a new one is fetched at once", () => {
  const urls = ownIconUrls("abc123def456");
  assert.equal(urls["32"], "/api/instance-icon?size=32&v=abc123def456");
  assert.equal(urls.maskable, "/api/instance-icon?size=maskable&v=abc123def456");
  const layout = readFileSync("app/layout.tsx", "utf8");
  assert.match(layout, /instanceIconUrls\(features\.ownIcon\)/);
  assert.doesNotMatch(layout, /hintek-workflow-/, "no fixed Workflow icon in the layout");
  assert.doesNotMatch(readFileSync("app/manifest.webmanifest/route.ts", "utf8"), /hintek-workflow-/);
});

test("an upload is drawn again as a square PNG; every size is made from it; a broken or tiny picture is refused", async () => {
  const wide = await sharp({ create: { width: 600, height: 300, channels: 4, background: { r: 10, g: 120, b: 200, alpha: 0.5 } } }).webp().toBuffer();
  const stored = await normalizeIcon(wide);
  const meta = await sharp(stored).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height, meta.hasAlpha], ["png", 512, 512, false]);
  for (const [size, pixels] of [["32", 32], ["192", 192], ["512", 512], ["maskable", 512], ["apple", 180]] as const) {
    const made = await sharp(await iconOfSize(stored, size)).metadata();
    assert.deepEqual([made.width, made.height], [pixels, pixels], size);
  }
  await assert.rejects(normalizeIcon(new TextEncoder().encode("<svg onload=alert(1)>")), IconError);
  await assert.rejects(normalizeIcon(await sharp({ create: { width: 20, height: 20, channels: 3, background: "#000" } }).png().toBuffer()), /för liten/);
});

test("the route: public sizes, the superadmin's upload and removal with Origin, only where it may", () => {
  const route = readFileSync("app/api/instance-icon/route.ts", "utf8");
  assert.match(route, /role !== "SUPERADMIN"/);
  assert.match(route, /features\.ownIcon/);
  for (const method of ["POST", "DELETE"]) assert.match(route.slice(route.indexOf(`export async function ${method}`)), /checkOrigin\(request\)/, method);
  assert.match(route, /ICON_MAX_BYTES/);
  assert.match(route, /ICON_TYPES/);
});
