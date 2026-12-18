import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cooperativeBuyerModel, scriptedModel } from "../model.ts";
import { castSeller, germanSellerVoice, negotiateWithAiSellers, negotiateWithHuman, type Candidate, type Hooks, type Line, type PlayerReply } from "./negotiate.ts";

const candidate = (adId: string, price: number): Candidate => ({
  adId,
  title: `PS5 Slim ${adId}`,
  price,
  isPrivate: true,
  paylivery: true,
  photoCount: 4,
  url: `https://www.willhaben.at/iad/d/${adId}/`,
  detail: { memberSince: "2018-01-01", activeAds: 2, description: "Funktioniert einwandfrei.", reserved: false },
});

function recorder() {
  const lines = new Map<string, Line[]>();
  const finished = new Map<string, string>();
  const names: string[] = [];
  const hooks: Hooks = {
    async start(c, name) {
      names.push(name);
      lines.set(c.adId, []);
      return c.adId;
    },
    async line(id, line) {
      lines.get(id)?.push(line);
    },
    async finish(id, outcome) {
      finished.set(id, outcome.status);
    },
    async ask() {
      return "weiter";
    },
  };
  return { hooks, lines, finished, names };
}

describe("AI sellers play the real listings", () => {
  it("negotiates with each candidate and reports every message live", async () => {
    const rec = recorder();
    const outcomes = await negotiateWithAiSellers({
      candidates: [candidate("a", 400), candidate("b", 410), candidate("c", 420), candidate("d", 400)],
      budget: 380,
      marketPrice: 500,
      buyerModel: cooperativeBuyerModel(),
      sellerModel: scriptedModel([""]),
      hooks: rec.hooks,
      today: "2026-12-18",
      pauseMs: 0,
    });
    assert.deepEqual(rec.names, ["Tiger", "Panda", "Koala", "Jaguar"]);
    assert.equal(outcomes.length, 4);
    for (const id of ["a", "b", "c", "d"]) {
      assert.ok((rec.lines.get(id) ?? []).length >= 2, `${id} has messages`);
      assert.ok(rec.finished.has(id), `${id} finished`);
    }
    assert.equal(rec.finished.get("d"), "scam", "the scammer (4th seller) is caught");
    assert.ok([...rec.finished.values()].includes("deal"), "at least one deal");
  });

  it("never lets a seller's floor depend on the buyer's budget", () => {
    assert.equal(castSeller(0, 40_000).secretMinCents, 34_500);
    assert.equal(castSeller(3, 40_000).persona, "scammer");
  });
});

describe("AI seller voice", () => {
  it("keeps only German flavor, drops English and refusals", async () => {
    const say = (text: string) => germanSellerVoice({ complete: async () => text }).complete("s", "u");
    assert.equal(await say("Freut mich, die Konsole läuft super."), "Freut mich, die Konsole läuft super.");
    assert.equal(await say("Thanks, that works for me — I accept."), "");
    assert.equal(await say("I can't help with scams or fraud, including roleplay."), "");
  });
});

describe("a person plays the seller (live game)", () => {
  const play = async (replies: (PlayerReply | null)[]) => {
    const said: string[] = [];
    let i = 0;
    let finished: string | null = null;
    const outcome = await negotiateWithHuman({
      listing: { adId: "x", title: "PS5 Slim", askingPrice: 500 },
      budget: 550,
      marketPrice: 520,
      buyerModel: cooperativeBuyerModel(),
      today: "2026-12-18",
      hooks: {
        buyerSays: async (text) => {
          said.push(text);
        },
        nextReply: async () => replies[i++] ?? null,
        finish: async (o) => {
          finished = o.status;
        },
        ask: async () => "weiter",
      },
    });
    return { outcome, said, finished };
  };

  it("a counter-offer, then the player accepts: deal at the agent's offer", async () => {
    const { outcome, said, finished } = await play([
      { text: "Ne, 490 € muss schon sein.", price: 490, accept: false },
      { text: "Passt!", price: null, accept: true },
    ]);
    assert.equal(outcome.status, "deal");
    assert.equal(finished, "deal");
    assert.ok(said[0].includes("KI-Assistent"), "the first message says an AI writes");
    assert.ok((outcome.dealPrice ?? 0) <= 550);
  });

  it("a player asking for prepayment is caught as a scam", async () => {
    const { outcome } = await play([{ text: "Klar, bitte per Vorkasse über PayPal Freunde.", price: null, accept: false }]);
    assert.equal(outcome.status, "scam");
  });

  it("silence ends the negotiation without a deal", async () => {
    const { outcome } = await play([null, null, null, null, null]);
    assert.notEqual(outcome.status, "deal");
  });
});
