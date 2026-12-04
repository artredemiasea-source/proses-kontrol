import assert from "node:assert/strict";
import test from "node:test";
import { planTemplateDeletion } from "./reference-lifecycle.js";

test("deletion removes the reference, its records, and only drawing assets no longer used", () => {
  const database = {
    templates: [
      { id: "tpl-a", partNo: "PART-A", drawingAssetId: "shared" },
      { id: "tpl-b", partNo: "PART-B", drawingAssetId: "shared" },
    ],
    records: [
      { id: "record-a1", templateId: "tpl-a", drawingAssetId: "old-a" },
      { id: "record-a2", templateId: "tpl-a", drawingAssetId: "shared" },
      { id: "record-b1", templateId: "tpl-b", drawingAssetId: "shared" },
    ],
    auditLogs: [
      { detail: "PART-A · Part A" },
      { detail: "PART-A · LOT-100 · KABUL" },
      { detail: "PART-B · Part B" },
      { detail: "Application settings updated" },
    ],
  };

  const plan = planTemplateDeletion(database, "tpl-a");

  assert.equal(plan.recordCount, 2);
  assert.deepEqual(plan.database.templates.map((item) => item.id), ["tpl-b"]);
  assert.deepEqual(plan.database.records.map((item) => item.id), ["record-b1"]);
  assert.deepEqual(plan.unusedAssetIds, ["old-a"]);
  assert.deepEqual(plan.database.auditLogs.map((entry) => entry.detail), ["PART-B · Part B", "Application settings updated"]);
  assert.equal(database.templates.length, 2);
  assert.equal(database.records.length, 3);
});

test("returns null when the reference does not exist", () => {
  assert.equal(planTemplateDeletion({ templates: [], records: [], auditLogs: [] }, "missing"), null);
});

test("keeps an original drawing asset while another reference still uses it", () => {
  const database = {
    templates: [
      { id: "tpl-a", drawingAssetId: "crop-a", originalDrawingAssetId: "source-shared" },
      { id: "tpl-b", drawingAssetId: "crop-b", originalDrawingAssetId: "source-shared" },
    ],
    records: [],
    auditLogs: [],
  };

  const plan = planTemplateDeletion(database, "tpl-a");

  assert.deepEqual(plan.unusedAssetIds, ["crop-a"]);
});
