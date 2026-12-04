import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import { applyPdfPageCrop, getNormalizedCropRect, normalizedCropToPdfBox } from "./drawing-crop.js";

test("normalizes a crop rectangle drawn in any direction", () => {
  assert.deepEqual(getNormalizedCropRect({ x: 0.75, y: 0.75 }, { x: 0.25, y: 0.25 }), {
    x: 0.25,
    y: 0.25,
    width: 0.5,
    height: 0.5,
  });
});

test("maps a top-left crop rectangle into an unrotated PDF page", () => {
  assert.deepEqual(normalizedCropToPdfBox(
    { x: 0.25, y: 0.2, width: 0.5, height: 0.6 },
    { width: 100, height: 200, transform: [1, 0, 0, -1, 0, 200] },
  ), { x: 25, y: 40, width: 50, height: 120 });
});

test("maps a crop rectangle into a rotated PDF page", () => {
  assert.deepEqual(normalizedCropToPdfBox(
    { x: 0, y: 0, width: 0.5, height: 1 },
    { width: 200, height: 100, transform: [0, 1, 1, 0, 0, 0] },
  ), { x: 0, y: 0, width: 100, height: 100 });
});

test("rejects invalid PDF viewports", () => {
  assert.throws(() => normalizedCropToPdfBox(
    { x: 0, y: 0, width: 1, height: 1 },
    { width: 100, height: 100, transform: [0, 0, 0, 0, 0, 0] },
  ), /dönüşümü geçersiz/);
});

test("applies the selected crop box without rasterizing the PDF page", async () => {
  const pdfDocument = await PDFDocument.create();
  const page = pdfDocument.addPage([200, 100]);
  const box = applyPdfPageCrop(
    pdfDocument,
    1,
    { x: 0.25, y: 0.2, width: 0.5, height: 0.6 },
    { width: 200, height: 100, transform: [1, 0, 0, -1, 0, 100] },
  );
  assert.deepEqual(box, { x: 50, y: 20, width: 100, height: 60 });
  assert.deepEqual(page.getCropBox(), box);
  assert.equal(page.getMediaBox().width, 200);
});
