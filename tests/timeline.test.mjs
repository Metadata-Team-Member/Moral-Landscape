import test from "node:test";
import assert from "node:assert/strict";
import { LANDMARKS, heightAt, elevationAt, buildContourSegments } from "../src/terrain.js";
import { CHAPTERS, DURATION, evaluateState } from "../src/timeline.js";

test("Terrain landmarks have distinct, expected elevations", () => {
  const v = elevationAt(LANDMARKS.valley.x, LANDMARKS.valley.z);
  const f = elevationAt(LANDMARKS.foothill.x, LANDMARKS.foothill.z);
  const a = elevationAt(LANDMARKS.peakA.x, LANDMARKS.peakA.z);
  const b = elevationAt(LANDMARKS.peakB.x, LANDMARKS.peakB.z);
  const c = elevationAt(LANDMARKS.peakC.x, LANDMARKS.peakC.z);

  assert.ok(v <= -65, "Deep valley should be deeply negative, got " + v);
  assert.ok(f >= 25 && f <= 48, "Foothill should be modest positive, got " + f);
  assert.ok(a >= 80 && a <= 98, "Peak A should be a high summit, got " + a);
  assert.ok(b >= 80 && b <= 98, "Peak B should be a high summit, got " + b);
  assert.ok(c >= 80 && c <= 98, "Peak C should be a high summit, got " + c);
  assert.ok(Math.abs(a - b) <= 8 && Math.abs(b - c) <= 8, "All three peaks should be comparable in height");
  assert.ok(c - f >= 40, "Peak C should sit clearly above the Foothill");
});

test("Contour segment generator produces non-empty segments", () => {
  const segs = buildContourSegments(0.5, 48, 34);
  assert.ok(segs.length > 60, "Expected contour segments at y=0.5");
  assert.equal(segs.length % 6, 0, "Each segment has 6 floats (x1,y1,z1,x2,y2,z2)");
});

test("Chapters cover 0..DURATION continuously with no camera jumps", () => {
  assert.equal(CHAPTERS.length, 5);
  assert.equal(CHAPTERS[0].start, 0);
  assert.equal(CHAPTERS[CHAPTERS.length - 1].end, DURATION);

  let prev = evaluateState(0);
  for (let t = 0.25; t <= DURATION; t += 0.25) {
    const cur = evaluateState(t);
    const dx = cur.camPos[0] - prev.camPos[0];
    const dy = cur.camPos[1] - prev.camPos[1];
    const dz = cur.camPos[2] - prev.camPos[2];
    const step = Math.hypot(dx, dy, dz);
    assert.ok(step < 0.35, "Camera jumped too far at t=" + t + ": " + step);
    prev = cur;
  }
});

test("Interactive mode overrides switch cleanly", () => {
  const peaks = evaluateState(10, "peaks");
  assert.equal(peaks.peaksFocus, 1.0);
  assert.equal(peaks.peakLinksAlpha, 1.0);

  const foothill = evaluateState(10, "foothill");
  assert.equal(foothill.foothillFocus, 1.0);
  assert.equal(foothill.travellerAlpha, 1.0);
  assert.ok(heightAt(foothill.travellerPos[0], foothill.travellerPos[2]) !== undefined);
});
