import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { scriptedModel } from "./model.ts";
import { createSeller, decideSellerMove } from "./seller.ts";

const normal = (t: string) => t.toLowerCase().replace(/\d+(?:[.,]\d+)?/g, "#").replace(/\s+/g, " ").trim();

describe("AI sellers sound like people and never repeat themselves", () => {
  it("Grok writes the whole message – no fixed sentence in front", async () => {
    const seller = createSeller({
      secret: { persona: "stubborn", secretMinCents: 50_000, hiddenDefect: null },
      askingCents: 59_000,
      title: "PS5 Slim",
      model: scriptedModel(["Hm, 580 € wär schon mein Preis – die ist echt top in Schuss."]),
    });
    const t = await seller.respond("Ich biete 450 €.", 45_000);
    assert.equal(t.message, "Hm, 580 € wär schon mein Preis – die ist echt top in Schuss.");
  });

  it("the same wording twice (even with another price) is replaced, so no two messages read alike", async () => {
    const seller = createSeller({
      secret: { persona: "stubborn", secretMinCents: 50_000, hiddenDefect: null },
      askingCents: 59_000,
      title: "PS5 Slim",
      model: scriptedModel(["Ich kann dir 580 € machen.", "Ich kann dir 570 € machen.", "Ich kann dir 560 € machen.", "Ich kann dir 550 € machen."]),
    });
    const said: string[] = [];
    for (const offer of [45_000, 45_000, 45_000, 45_000]) said.push((await seller.respond("Ich biete 450 €.", offer)).message);
    assert.equal(new Set(said.map(normal)).size, said.length, said.join(" | "));
    for (const [k, price] of ["580", "570", "560", "550"].entries()) assert.match(said[k], new RegExp(`${price} €`));
  });

  it("a real argument from the buyer moves the seller further", () => {
    const secret = { persona: "stubborn" as const, secretMinCents: 50_000, hiddenDefect: null };
    const plain = decideSellerMove({ secret, currentAskCents: 59_000, buyerOfferCents: 45_000 });
    const argued = decideSellerMove({ secret, currentAskCents: 59_000, buyerOfferCents: 45_000, buyerArgued: true });
    assert.ok(argued.askCents < plain.askCents, `${argued.askCents} vs ${plain.askCents}`);
  });
});
