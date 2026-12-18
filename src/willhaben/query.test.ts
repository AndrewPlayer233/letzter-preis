import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generalQuery, mainQuery } from "./query.ts";

describe("search words = the main item only", () => {
  it("drops wishes, accessories, prices and filler words", () => {
    assert.equal(mainQuery("ps5 controller"), "ps5");
    assert.equal(mainQuery("gebrauchte PS5 mit Controller für 550 €"), "ps5");
    assert.equal(mainQuery("PS5-Konsole"), "ps5");
    assert.equal(mainQuery("PS5 Konsole gern mit Spielen"), "ps5");
  });

  it("drops English filler words too", () => {
    assert.equal(mainQuery("PS5 console for 550 € with controller"), "ps5");
    assert.equal(mainQuery("used PS5 Slim, max 450 euros"), "ps5 slim");
    assert.equal(mainQuery("cheap ps5 up to 500 euro including games"), "ps5");
  });

  it("keeps the variant the buyer asked for", () => {
    assert.equal(mainQuery("PS5 Slim"), "ps5 slim");
    assert.equal(mainQuery("ps5 slim digital, maximal 550 €"), "ps5 slim digital");
  });

  it("falls back to the product when nothing is left", () => {
    assert.equal(mainQuery("Konsole mit Controller", "PS5"), "ps5");
  });

  it("the general word widens a narrow search", () => {
    assert.equal(generalQuery("ps5 slim"), "ps5");
    assert.equal(generalQuery("sony ps5"), "ps5");
    assert.equal(generalQuery("ps5"), "ps5");
  });
});
