import test from "node:test";
import assert from "node:assert/strict";
import { getOvalDrawingMarkerGeometry } from "./drawing-markers.js";

test("oval marker geometry follows its drawn axis and ovality", () => {
  const geometry = getOvalDrawingMarkerGeometry({
    x1: 0.2,
    y1: 0.3,
    x2: 0.6,
    y2: 0.7,
    ovality: 0.25,
  });
  assert.equal(geometry.cx, 400);
  assert.equal(geometry.cy, 500);
  assert.ok(Math.abs(geometry.rx - Math.hypot(400, 400) / 2) < 0.000001);
  assert.ok(Math.abs(geometry.ry - geometry.rx * 0.25) < 0.000001);
  assert.equal(geometry.rotation, 45);
});

test("oval marker geometry accounts for drawing aspect ratio", () => {
  const geometry = getOvalDrawingMarkerGeometry({
    x1: 0.2,
    y1: 0.3,
    x2: 0.6,
    y2: 0.7,
    ovality: 0.5,
  }, 500);
  assert.equal(geometry.cy, 250);
  assert.ok(Math.abs(geometry.rotation - Math.atan2(200, 400) * 180 / Math.PI) < 0.000001);
});

test("oval marker geometry clamps ovality to its supported range", () => {
  const marker = { x1: 0, y1: 0, x2: 1, y2: 0 };
  assert.equal(
    getOvalDrawingMarkerGeometry({ ...marker, ovality: 0 }).ry,
    getOvalDrawingMarkerGeometry({ ...marker, ovality: 0.15 }).ry,
  );
  assert.equal(
    getOvalDrawingMarkerGeometry({ ...marker, ovality: 2 }).ry,
    getOvalDrawingMarkerGeometry({ ...marker, ovality: 1 }).ry,
  );
});
