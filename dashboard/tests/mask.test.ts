import assert from "node:assert/strict";
import { test } from "node:test";
import { maskAmounts, moneyAmounts } from "../convex/mask.ts";

test("finds money amounts in many spellings", () => {
  assert.deepEqual(moneyAmounts("PS5 für 380€"), ["380"]);
  assert.deepEqual(moneyAmounts("höchstens 1.200 Euro, eher € 950").sort(), ["1200", "950"]);
  assert.deepEqual(moneyAmounts("eine PS5 mit 2 Controllern"), []);
});

test("hides the named amounts everywhere, other numbers stay", () => {
  const amounts = moneyAmounts("PS5 für 380 €");
  assert.equal(maskAmounts("PS5 für 380 €", amounts), "PS5 für ••• €");
  assert.equal(maskAmounts("Unter 380 findest du viele, 2 Controller dabei", amounts), "Unter ••• findest du viele, 2 Controller dabei");
  assert.equal(maskAmounts("1.200 oder 1200", moneyAmounts("bis 1200 €")), "••• oder •••");
});

test("nothing named, nothing hidden", () => {
  assert.equal(maskAmounts("Kostet 400 €", []), "Kostet 400 €");
});
