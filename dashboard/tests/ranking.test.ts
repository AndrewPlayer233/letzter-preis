import assert from "node:assert/strict";
import { test } from "node:test";
import { rank, sortedOut } from "../lib/ranking.ts";

const items = [
  { id: "a", price: 450, safety: 60, skip: null },
  { id: "b", price: 390, safety: 90, skip: null },
  { id: "c", price: null, safety: 95, skip: null },
  { id: "d", price: 300, safety: 60, skip: null },
  { id: "e", price: 40, safety: 15, skip: "Zubehör, keine Konsole" },
];
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

test("by price: cheapest first, no price last, sorted-out listings not ranked", () => {
  assert.deepEqual(ids(rank(items, "price")), ["d", "b", "a", "c"]);
});

test("by safety: safest first, the cheaper one wins a tie", () => {
  assert.deepEqual(ids(rank(items, "safety")), ["c", "b", "d", "a"]);
});

test("sorted-out listings are listed apart", () => {
  assert.deepEqual(ids(sortedOut(items)), ["e"]);
});
