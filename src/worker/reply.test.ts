import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cooperativeBuyerModel } from "../model.ts";
import { negotiateWithHuman, type PlayerReply } from "./negotiate.ts";
import { acceptsInText, priceInText } from "./reply.ts";

describe("a price written into the message counts", () => {
  it("reads the price from the text, not from product names", () => {
    assert.equal(priceInText("Das ist etwas zu wenig, treffen wir uns in der Mitte bei 615", 65_000), 61_500);
    assert.equal(priceInText("Dann machen wir 610 und es passt", 65_000), 61_000);
    assert.equal(priceInText("Nein ich verkaufe nur die PS5 so wie in der Anzeige. 550€", 60_000), 55_000);
    assert.equal(priceInText("Minimum 549,50 Euro", 60_000), 54_900);
    assert.equal(priceInText("PS 5 Slim mit 1 TB, gekauft 2023", 65_000), null);
    assert.equal(priceInText("Das ist viel zu wenig", 65_000), null);
  });

  it("knows a yes without a number – and a no", () => {
    assert.equal(acceptsInText("Passt, abgemacht!"), true);
    assert.equal(acceptsInText("ok"), true);
    assert.equal(acceptsInText("Deal 🙂"), true);
    assert.equal(acceptsInText("Das passt nicht"), false);
    assert.equal(acceptsInText("Kein Deal"), false);
    assert.equal(acceptsInText("Ok, ich überlege noch"), false);
  });
});

describe("live game: the agent never takes the full price when the player names a lower one", () => {
  const play = (replies: PlayerReply[]) => {
    let i = 0;
    return negotiateWithHuman({
      listing: { adId: "a2", title: "PS 5 Slim Digital Edition, 1 TB", askingPrice: 650 },
      budget: 650,
      marketPrice: 650,
      buyerModel: cooperativeBuyerModel(),
      today: "2026-12-18",
      hooks: { buyerSays: async () => {}, nextReply: async () => replies[i++] ?? null, finish: async () => {}, ask: async () => "weiter" },
    });
  };

  it("Andrey2: 615, then „610 und es passt“ in the text – a deal at 610 €, not 650 €", async () => {
    const outcome = await play([
      { text: "Das ist etwas zu wenig, treffen wir uns in der Mitte bei 615", price: null, accept: false },
      { text: "Dann machen wir 610 und es passt", price: null, accept: false },
    ]);
    assert.equal(outcome.status, "deal");
    assert.equal(outcome.dealPrice, 610);
  });

  it("„Passt, abgemacht“ without a number is a deal at the agent's own offer", async () => {
    const outcome = await play([{ text: "Passt, abgemacht!", price: null, accept: false }]);
    assert.equal(outcome.status, "deal");
    assert.ok((outcome.dealPrice ?? 999) < 600, `deal ${outcome.dealPrice}`);
  });
});

describe("no false deals", () => {
  it("'already sold' or 'sorry' is never a yes – a plain 'Sold!' still is", () => {
    assert.equal(acceptsInText("Sorry, already sold"), false);
    assert.equal(acceptsInText("Sold to someone else, sorry"), false);
    assert.equal(acceptsInText("Leider schon verkauft"), false);
    assert.equal(acceptsInText("Sold!"), true);
    assert.equal(acceptsInText("Deal 🙂"), true);
  });
});
