import assert from "node:assert/strict";
import test from "node:test";
import { formBlockSchema, type FormLeafBlock } from "../lib/workflow/form-document";
import { emptyEditorDocument, emptySection, insertionPoint, removeBlock, type EditorDocument } from "../lib/workflow/form-editor";
import { currentStep, formSteps, stepBeside, stepCount } from "../lib/workflow/form-steps";

// En punkt i taget (ärende #76): the phone's editor steps through the form's sections and blocks in reading order.
const leaf = (id: string) => formBlockSchema.parse({ id, type: "field", key: id, label: id.toUpperCase(), input: "text" }) as FormLeafBlock;
function sample(): EditorDocument {
  const document = emptyEditorDocument();
  document.blocks[0] = { ...document.blocks[0], id: "s1", title: "Först", blocks: [leaf("a"), leaf("b")] };
  document.blocks.push({ ...emptySection("Sedan"), id: "s2", blocks: [leaf("c")] });
  document.blocks.push({ ...emptySection("Tomt"), id: "s3", blocks: [] });
  return document;
}

test("one point at a time: every section and then its blocks, in reading order, with their place", () => {
  const steps = formSteps(sample());
  assert.deepEqual(steps.map((step) => step.id), ["s1", "a", "b", "s2", "c", "s3"]);
  assert.deepEqual(steps[0], { id: "s1", kind: "section", sectionId: "s1", section: 0, index: -1 });
  assert.deepEqual(steps[4], { id: "c", kind: "block", sectionId: "s2", section: 1, index: 0 });
  assert.deepEqual(formSteps({ blocks: [] }), []);
});

test("one point at a time: the chosen point is shown; without one the first, and Föregående/Nästa stop at the ends", () => {
  const steps = formSteps(sample());
  assert.equal(currentStep(steps, null, 0), 0);
  assert.equal(currentStep(steps, "c", 0), 4);
  assert.equal(currentStep(steps, "finns-inte", 2), 2, "an unknown choice keeps the place");
  assert.equal(stepBeside(steps, 0, -1), null);
  assert.equal(stepBeside(steps, 0, 1)?.id, "a");
  assert.equal(stepBeside(steps, 5, 1), null);
  assert.equal(stepBeside(steps, 5, -1)?.id, "c");
  assert.equal(stepBeside([], -1, 1), null);
  assert.equal(currentStep([], null, 3), -1);
  assert.equal(stepCount(0, 6), "Punkt 1 av 6");
  assert.equal(stepCount(-1, 0), "Inga punkter");
});

test("one point at a time: a removed point gives its place to the next one, or to the one before when it was last", () => {
  const document = sample();
  const before = formSteps(document);
  const at = currentStep(before, "b", 0);
  const after = formSteps(removeBlock(document, "b"));
  assert.equal(after[currentStep(after, null, at)].id, "s2", "the next point takes the place");
  const last = currentStep(before, "s3", 0);
  const shorter = formSteps({ blocks: document.blocks.slice(0, 2) });
  assert.equal(shorter[currentStep(shorter, null, last)].id, "c", "the last point removed: the one before");
});

test("one point at a time: Lägg till puts the new block after the point shown, also when nothing is selected on the sheet", () => {
  const document = sample();
  assert.deepEqual(insertionPoint(document, "a"), { sectionId: "s1", index: 1 });
  assert.deepEqual(insertionPoint(document, "s2"), { sectionId: "s2", index: 1 });
  assert.deepEqual(insertionPoint(document, null), { sectionId: "s3", index: 0 });
});
