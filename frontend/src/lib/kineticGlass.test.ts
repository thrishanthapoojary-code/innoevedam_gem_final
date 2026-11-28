import test from "node:test";
import assert from "node:assert/strict";
import {
  computeScrollDispersion,
  generateScatterVector,
} from "./kineticGlass";

test("generateScatterVector produces distinct organic offsets across indices and seeds", () => {
  const a0 = generateScatterVector(101, 0, 1);
  const a1 = generateScatterVector(101, 1, 1);
  const b0 = generateScatterVector(909, 0, 1);

  assert.notEqual(a0.x, a1.x);
  assert.notEqual(a0.y, b0.y);
  assert.ok(Math.hypot(a0.x, a0.y) >= 20 && Math.hypot(a0.x, a0.y) <= 105);
  assert.ok(Math.abs(a0.rotate) <= 6);
  assert.ok(a0.scale >= 0.9 && a0.scale <= 0.97);
});

test("computeScrollDispersion locks to exact alignment inside viewport center band", () => {
  const vec = generateScatterVector(42, 2, 1);
  const center = computeScrollDispersion(0, vec, 1);
  const nearCenter = computeScrollDispersion(0.25, vec, 1);

  assert.equal(center.aligned, true);
  assert.equal(center.tx, 0);
  assert.equal(center.ty, 0);
  assert.equal(center.rotate, 0);
  assert.equal(center.scale, 1);
  assert.equal(center.opacity, 1);
  assert.equal(nearCenter.aligned, true);
  assert.equal(nearCenter.tx, 0);
});

test("computeScrollDispersion disperses smoothly as element scrolls away from center", () => {
  const vec = { x: 64, y: -42, rotate: 4.5, scale: 0.93, delay: 0.1, blur: 5 };
  const topEdge = computeScrollDispersion(-0.95, vec, 1);
  const bottomEdge = computeScrollDispersion(0.95, vec, 1);

  assert.equal(topEdge.aligned, false);
  assert.ok(topEdge.ty < 0, "scrolling above viewport should drift upward");
  assert.ok(bottomEdge.ty > 0, "scrolling below viewport should drift downward");
  assert.ok(Math.abs(topEdge.tx) > 10);
  assert.ok(topEdge.opacity < 0.85 && topEdge.opacity >= 0.28);
  assert.ok(topEdge.scale < 1 && topEdge.scale >= 0.92);
});
