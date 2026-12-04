import test from "node:test";
import assert from "node:assert/strict";
import { calculateOverallResult, computeDeviation, parseNumber } from "./core.js";

test("parses Turkish decimal commas and rejects invalid values", () => {
  assert.equal(parseNumber(" 4,75 "), 4.75);
  assert.equal(parseNumber(""), null);
  assert.throws(() => parseNumber("4,7,5"), /Geçersiz sayısal değer/);
});

test("accepts measurements exactly on either limit", () => {
  assert.deepEqual(computeDeviation(-0.3, 0.3, [-0.3, 0.3]), {
    status: "OK",
    deviation: 0,
    display: "SAPMA YOK",
  });
});

test("reports the greatest excursion when measurements exceed both limits", () => {
  const result = computeDeviation(4.8, 5.2, [4.6, 5.5]);
  assert.equal(result.status, "NOK");
  assert.equal(result.deviation, 0.3);
  assert.equal(result.display, "+0,3");
});

test("a control is RED for visual, dimensional, or process failures", () => {
  const inSpec = [{ lowerLimit: 1, upperLimit: 2, values: [1.5] }];
  assert.equal(calculateOverallResult("OK", inSpec, { question: "OK" }), "KABUL");
  assert.equal(calculateOverallResult("NOK", inSpec, {}), "RED");
  assert.equal(calculateOverallResult("OK", [{ lowerLimit: 1, upperLimit: 2, values: [2.1] }], {}), "RED");
  assert.equal(calculateOverallResult("OK", inSpec, { question: "NOK" }), "RED");
});
