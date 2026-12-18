import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_VIEWPORT, MAX_WIDTH, MIN_WIDTH, sameSize, viewportFor } from "./viewport.ts";

const ratio = (s: { width: number; height: number }) => s.width / s.height;

describe("browser window follows the Chrome panel", () => {
  it("keeps the panel's shape, so nothing has to be cut", () => {
    for (const panel of [{ width: 520, height: 560 }, { width: 300, height: 700 }, { width: 900, height: 380 }]) {
      const v = viewportFor(panel);
      assert.ok(Math.abs(ratio(v) - ratio(panel)) < 0.02, `${JSON.stringify(panel)} -> ${JSON.stringify(v)}`);
    }
  });

  it("stays in willhaben's one-column width", () => {
    assert.equal(viewportFor({ width: 200, height: 300 }).width, MIN_WIDTH);
    assert.equal(viewportFor({ width: 1400, height: 700 }).width, MAX_WIDTH);
    assert.equal(viewportFor({ width: 480, height: 500 }).width, 600);
  });

  it("falls back to a default for an unknown panel", () => {
    assert.deepEqual(viewportFor({ width: 0, height: 0 }), DEFAULT_VIEWPORT);
    assert.deepEqual(viewportFor({ width: Number.NaN, height: 400 }), DEFAULT_VIEWPORT);
  });

  it("ignores tiny changes", () => {
    assert.equal(sameSize({ width: 600, height: 700 }, { width: 602, height: 699 }), true);
    assert.equal(sameSize({ width: 600, height: 700 }, { width: 640, height: 700 }), false);
  });
});
