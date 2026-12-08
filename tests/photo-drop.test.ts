import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { acceptPhotos, dragHasFiles, PHOTO_MAX_BYTES, PHOTO_TYPES } from "../lib/self-inspection/photo-files";

// #30 (2026-12-04): dra och släpp bilder i den gemensamma bildväljaren, with the same checks as Välj bilder and the servers.

const file = (name: string, type: string, size = 1000) => ({ name, type, size });

test("the same types and size as the servers: JPG, PNG or WebP of at most 10 MB", () => {
  assert.deepEqual([...PHOTO_TYPES], ["image/jpeg", "image/png", "image/webp"]);
  assert.equal(PHOTO_MAX_BYTES, 10_000_000);
  const server = readFileSync("app/api/maintenance/images/route.ts", "utf8");
  assert.match(server, /\["image\/jpeg", "image\/png", "image\/webp"\]/, "the maintenance pictures take the same types");
  assert.match(readFileSync("lib/workflow/attachment-file.ts", "utf8"), /MAX_ATTACHMENT_BYTES = 10_000_000/, "and the same size");
});

test("dropped pictures are added, and what cannot be is named in one sentence", () => {
  const all = acceptPhotos([file("a.jpg", "image/jpeg"), file("b.png", "image/png"), file("c.webp", "image/webp")], 0, 20);
  assert.deepEqual([all.accepted.map((item) => item.name), all.refused], [["a.jpg", "b.png", "c.webp"], ""]);
  const mixed = acceptPhotos([file("a.jpg", "image/jpeg"), file("ritning.pdf", "application/pdf"), file("stor.jpg", "image/jpeg", PHOTO_MAX_BYTES + 1), file("tom.png", "image/png", 0)], 0, 20);
  assert.deepEqual(mixed.accepted.map((item) => item.name), ["a.jpg"]);
  assert.equal(mixed.refused, "”ritning.pdf” går inte att lägga till. Bilder ska vara JPG, PNG eller WebP. ”stor.jpg” är större än 10 MB. ”tom.png” är tom.");
  const two = acceptPhotos([file("x.heic", "image/heic"), file("y.gif", "image/gif")], 0, 20);
  assert.equal(two.refused, "”x.heic” och ”y.gif” går inte att lägga till. Bilder ska vara JPG, PNG eller WebP.");
  assert.equal(acceptPhotos([file("max.jpg", "image/jpeg", PHOTO_MAX_BYTES)], 0, 20).accepted.length, 1, "exactly 10 MB is taken");
});

test("never more than the page takes", () => {
  const many = Array.from({ length: 5 }, (_, index) => file(`${index}.jpg`, "image/jpeg"));
  const result = acceptPhotos(many, 18, 20);
  assert.deepEqual(result.accepted.map((item) => item.name), ["0.jpg", "1.jpg"]);
  assert.equal(result.refused, "Högst 20 bilder, så 3 bilder kom inte med.");
  assert.equal(acceptPhotos(many.slice(0, 2), 2, 3).refused, "Högst 3 bilder, så 1 bild kom inte med.");
});

test("only a drag that carries files is a drop of pictures", () => {
  assert.equal(dragHasFiles(["Files"]), true);
  assert.equal(dragHasFiles(["text/plain", "text/uri-list"]), false, "a dragged link or text is not a picture");
  assert.equal(dragHasFiles(null), false);
});

test("the shared picker takes drops, marks the area and says what was refused; a phone keeps Ta foto and Välj bilder", () => {
  const source = readFileSync("features/self-inspection/deviation-photos.tsx", "utf8");
  // The drop itself is shared with the documents since 2026-12-07: components/file-drop.tsx.
  const drop = readFileSync("components/file-drop.tsx", "utf8");
  for (const handler of ["onDragEnter", "onDragOver", "onDragLeave", "onDrop"]) assert.match(drop, new RegExp(handler), handler);
  assert.match(drop, /dragHasFiles\(event\.dataTransfer\.types\)/, "only a drag that carries files");
  assert.match(source, /useFileDrop\(/, "the picker uses the shared drop");
  assert.match(source, /acceptPhotos\(/, "the same checks for Välj bilder and a drop");
  assert.match(source, /data-testid="deviation-photo-refused"/);
  assert.match(drop, /\[@media\(pointer:fine\)\]:inline/, "the drop hint only where there is a mouse");
  assert.match(source, /<DropHint /);
  assert.match(readFileSync("features/documents/documents-panel.tsx", "utf8"), /useFileDrop\(/, "the documents take drops the same way");
  assert.match(source, /Ta foto/);
  assert.match(source, /Välj bilder/);
  for (const page of ["features/maintenance/maintenance-page.tsx", "features/self-inspection/deviations.tsx", "features/operator/report-view.tsx"]) assert.match(readFileSync(page, "utf8"), /<PhotoPicker /, `${page} uses the shared picker`);
});
