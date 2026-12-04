import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { degrees, PDFDocument } from "pdf-lib";
import { applyStampsToPdf, getPdfStampPlacement } from "./drawing-stamps.js";

const aspectRatio = 549 / 192;
const stampBytes = new Uint8Array(await readFile(new URL("./assets/controlled-copy-stamp.png", import.meta.url)));

test("maps normalized stamp coordinates onto a PDF page", () => {
  const placement = getPdfStampPlacement(
    { x: 0.25, y: 0.75, width: 0.2, rotation: 0 },
    { width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] },
    aspectRatio,
  );

  assert.equal(placement.x, 90);
  assert.ok(Math.abs(placement.y - (800 - 0.75 * 800 - 60 / aspectRatio)) < 1e-10);
  assert.equal(placement.width, 120);
  assert.ok(Math.abs(placement.rotation) < 1e-10);
});

test("maps stamp rotation through a rotated PDF page viewport", () => {
  const placement = getPdfStampPlacement(
    { x: 0.5, y: 0.5, width: 0.2, rotation: 0 },
    { width: 800, height: 600, transform: [0, 1, 1, 0, 0, 0] },
    aspectRatio,
  );

  assert.equal(placement.width, 160);
  assert.equal(placement.height, 160 / aspectRatio);
  assert.equal(placement.rotation, 90);
});

test("embeds stamp images in the selected PDF pages", async () => {
  const document = await PDFDocument.create();
  document.addPage([600, 800]);
  const originalBytes = await document.save();
  const viewport = { width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] };

  await applyStampsToPdf(
    document,
    [{ page: 1, x: 0.5, y: 0.5, width: 0.25, rotation: 12 }],
    stampBytes,
    [viewport],
    degrees,
    aspectRatio,
  );

  const outputBytes = await document.save();
  const exported = await PDFDocument.load(outputBytes);
  assert.equal(exported.getPageCount(), 1);
  assert.ok(outputBytes.byteLength > originalBytes.byteLength);
  assert.match(Buffer.from(outputBytes).toString("latin1"), /\/Subtype \/Image/);
});
