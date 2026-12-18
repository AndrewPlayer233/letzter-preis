import assert from "node:assert/strict";
import { test } from "node:test";
import { spreadPoints } from "../lib/geo.ts";

const at = (id: string, lat: number | null, lng: number | null) => ({ id, lat, lng });

test("listings without coordinates stay off the map", () => {
  assert.deepEqual(spreadPoints([at("a", null, null), at("b", 48.2, null)]), []);
});

test("a single listing keeps its exact place", () => {
  assert.deepEqual(spreadPoints([at("a", 48.2, 16.37)]), [{ id: "a", lat: 48.2, lng: 16.37 }]);
});

test("listings on the same spot are fanned out a little, so each can be clicked", () => {
  const points = spreadPoints([at("a", 48.2, 16.37), at("b", 48.2, 16.37), at("c", 48.2, 16.37)]);
  assert.equal(points.length, 3);
  assert.deepEqual(points[0], { id: "a", lat: 48.2, lng: 16.37 });
  const keys = new Set(points.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`));
  assert.equal(keys.size, 3, "no two markers on top of each other");
  for (const p of points) {
    assert.ok(Math.abs(p.lat - 48.2) < 0.01 && Math.abs(p.lng - 16.37) < 0.01, "still in the same district");
  }
});
