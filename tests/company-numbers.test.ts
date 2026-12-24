import assert from "node:assert/strict";
import { test } from "node:test";
import { checkCompanyNumbers, companyNumberProblem } from "../lib/kfid/company-numbers";
import { companyDocumentGaps, companySenderOf, mergeCompanyDetails } from "../lib/kfid/company";

// Siffrorna på fakturan (granskningen 2026-12-23): bankgiro 123, momsnummer ABC and postnummer 1 were saved and printed on the invoice.
test("a number that cannot be right is told, an ordinary one and an empty one are not", () => {
  for (const [key, value] of [["bankgiro", "123"], ["bankgiro", "123-4567"], ["plusgiro", "1"], ["plusgiro", "12 34 56-7"], ["vatNumber", "ABC"], ["vatNumber", "SE1"], ["vatNumber", "SE556000123401"], ["postalCode", "1"], ["postalCode", "123 456"], ["postalCode", "abc"]] as const)
    assert.notEqual(companyNumberProblem(key, value), "", `${key} ${value}`);
  for (const [key, value] of [["bankgiro", "123-4566"], ["bankgiro", "999-9996"], ["bankgiro", " "], ["plusgiro", "12 34 56-6"], ["vatNumber", "SE556000000001"], ["vatNumber", "se 556000-0000 01"], ["vatNumber", "DE123456789"], ["postalCode", "123 45"], ["postalCode", "12345"], ["postalCode", "NO-0150"], ["postalCode", ""]] as const)
    assert.equal(companyNumberProblem(key, value), "", `${key} ${value}`);
});

test("only a new value is refused; a profile saved before the check stays readable and can be saved again", () => {
  const stored = { bankgiro: "123", vatNumber: "ABC", registeredOffice: "Stad" };
  assert.throws(() => mergeCompanyDetails({}, { bankgiro: "123" }), /7 eller 8 siffror/);
  assert.equal(mergeCompanyDetails(stored, { bankgiro: "123", registeredOffice: "Ort" }).registeredOffice, "Ort");
  assert.throws(() => checkCompanyNumbers(stored, { bankgiro: "1234" }));
  assert.equal(companySenderOf(stored)?.bankgiro, "123");
  assert.ok(!companyDocumentGaps(stored).some((gap) => gap.key === "giro"));
});
