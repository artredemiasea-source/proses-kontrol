import assert from "node:assert/strict";
import test from "node:test";
import { validateDrawingAsset } from "./drawing-assets.js";

test("accepts supported drawing formats and infers MIME type from extension", () => {
  assert.equal(validateDrawingAsset({ name: "part.png", type: "", size: 12 }), "image/png");
  assert.equal(validateDrawingAsset({ name: "part.jpg", type: "image/jpeg", size: 12 }), "image/jpeg");
  assert.equal(validateDrawingAsset({ name: "part.pdf", type: "application/pdf", size: 12 }), "application/pdf");
});

test("rejects unsupported, mismatched, empty, and oversized drawing files", () => {
  assert.throws(() => validateDrawingAsset({ name: "part.svg", type: "image/svg+xml", size: 12 }), /PNG, JPG veya PDF/);
  assert.throws(() => validateDrawingAsset({ name: "part.pdf", type: "image/jpeg", size: 12 }), /uzantısı/);
  assert.throws(() => validateDrawingAsset({ name: "part.png", type: "image/png", size: 0 }), /boş/);
  assert.throws(() => validateDrawingAsset({ name: "part.png", type: "image/png", size: 40 * 1024 * 1024 + 1 }), /40 MB/);
});
