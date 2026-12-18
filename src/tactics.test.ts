import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chooseTactic, tacticHint } from "./tactics.ts";

const base = { used: [], askingCents: 60_000, marketCents: 55_000, competitorCents: null, offerCents: 50_000 };

describe("negotiation tactics", () => {
  it("opens with the market as anchor when the listing is above it, else with real interest", () => {
    assert.equal(chooseTactic({ ...base, phase: "open" }), "market");
    assert.equal(chooseTactic({ ...base, phase: "open", marketCents: 70_000 }), "rapport");
  });

  it("an opening far below the asking price is said honestly", () => {
    assert.equal(chooseTactic({ ...base, phase: "open", offerCents: 40_000 }), "empathy");
  });

  it("never uses the same tactic twice while others are left", () => {
    const used: ReturnType<typeof chooseTactic>[] = [];
    for (let i = 0; i < 4; i++) used.push(chooseTactic({ ...base, phase: "hold", used }));
    assert.equal(new Set(used).size, used.length);
  });

  it("names a competitor only when there is a cheaper one", () => {
    const withCompetitor = chooseTactic({ ...base, phase: "hold", used: ["convenience", "bundle"], competitorCents: 48_000 });
    assert.equal(withCompetitor, "alternatives");
    assert.match(tacticHint("alternatives", { competitorEuros: 480, marketEuros: 550 }), /480/);
    assert.doesNotMatch(tacticHint("alternatives", { competitorEuros: null, marketEuros: 550 }), /\d{3}/);
  });

  it("the final round is a clear last offer", () => {
    assert.equal(chooseTactic({ ...base, phase: "final" }), "final");
  });

  it("no hint ever talks about a budget", () => {
    for (const t of ["rapport", "market", "empathy", "reciprocity", "convenience", "bundle", "best_price", "alternatives", "calibrated", "label", "conditional", "no_question", "final", "door_open"] as const) {
      assert.doesNotMatch(tacticHint(t, { competitorEuros: 480, marketEuros: 550 }), /budget|limit|maximum/i, t);
    }
  });
});

import { runNegotiations, type SellerHandle } from "./loop.ts";
import { cooperativeBuyerModel } from "./model.ts";
import { simListing } from "./scenario.ts";

describe("the agent keeps trying before it gives up", () => {
  it("against a stubborn seller above the budget: holds, varies its arguments, makes a last offer, leaves politely", async () => {
    const stubborn: SellerHandle = {
      async respond() {
        return { message: "Unter 600 € geht nix.", askCents: 60_000, intent: "counter" };
      },
    };
    const buyer = cooperativeBuyerModel();
    const [r] = await runNegotiations({
      listings: [{ ...simListing("s"), priceCents: 62_000, marketPriceCents: 58_000 }],
      sellers: [stubborn],
      budgetCents: 55_000,
      targetCents: null,
      buyerModel: buyer,
      user: { ask: async () => "weiter" },
      notes: [],
    });
    const prompts = buyer.prompts.map((p) => JSON.parse(p.slice(p.indexOf("{"))) as { kind: string; tactic: string | null; offerEuros: number | null });
    const offers = prompts.filter((p) => p.kind === "offer");
    const tactics = new Set(offers.map((p) => p.tactic));
    console.log("    Verlauf:", offers.map((p) => `${p.offerEuros} € (${p.tactic})`).join(" → "));
    assert.ok(offers.length >= 6, `${offers.length} offers`);
    assert.ok(tactics.size >= 5, `tactics: ${[...tactics].join(", ")}`);
    assert.ok(offers.every((p) => (p.offerEuros ?? 0) <= 533), "never above budget minus 3 %");
    assert.equal(offers.at(-1)?.tactic, "final", "a clear last offer before leaving");
    assert.equal(prompts.at(-1)?.tactic, "door_open");
    assert.equal(r.outcome, "walked");
  });

  it("a seller who moves gets a deal – the agent does not raise while the seller stands still", async () => {
    const asks = [58_000, 58_000, 56_000, 54_000, 52_500];
    let i = 0;
    const moving: SellerHandle = {
      async respond(_text, offer) {
        const ask = asks[Math.min(i++, asks.length - 1)];
        if (offer !== null && offer >= 52_500) return { message: "Passt!", askCents: offer, intent: "accept" };
        return { message: `Ich kann ${ask / 100} € machen.`, askCents: ask, intent: "counter" };
      },
    };
    const buyer = cooperativeBuyerModel();
    const [r] = await runNegotiations({
      listings: [{ ...simListing("m"), priceCents: 60_000, marketPriceCents: 58_000 }],
      sellers: [moving],
      budgetCents: 55_000,
      targetCents: null,
      buyerModel: buyer,
      user: { ask: async () => "weiter" },
      notes: [],
    });
    const offers = buyer.prompts
      .map((p) => JSON.parse(p.slice(p.indexOf("{"))) as { kind: string; offerEuros: number | null })
      .filter((p) => p.kind === "offer")
      .map((p) => p.offerEuros);
    assert.equal(r.outcome, "accepted");
    assert.ok((r.agreedCents ?? 0) <= 53_300);
    assert.equal(offers[1], offers[2], "seller stood still (580 → 580): the agent held instead of raising");
  });
});

import { openingOfferCents } from "./policy.ts";

describe("research-based bargaining (Ackerman, contingent concessions)", () => {
  it("never opens at its own limit: leaves room for decreasing steps", () => {
    // Andrey2: asking 600 €, budget 480 € -> limit 465 €. Before: opened at 465 € and could not move.
    const open = openingOfferCents({ askingCents: 60_000, marketCents: 55_000, budgetCents: 48_000, targetCents: null });
    assert.ok(open !== null && open <= 43_000 && open >= 42_000, `opening ${open}`);
  });

  it("concedes in shrinking steps and holds at most once when the seller does not move", async () => {
    const asks = [55_000, 55_000, 55_000, 55_000, 55_000, 55_000, 55_000, 55_000];
    let i = 0;
    const firm: SellerHandle = {
      async respond() {
        const ask = asks[Math.min(i++, asks.length - 1)];
        return { message: `Minimum ${ask / 100} €.`, askCents: ask, intent: "counter" };
      },
    };
    const buyer = cooperativeBuyerModel();
    await runNegotiations({
      listings: [{ ...simListing("a2"), priceCents: 60_000, marketPriceCents: 55_000 }],
      sellers: [firm],
      budgetCents: 48_000,
      targetCents: null,
      buyerModel: buyer,
      user: { ask: async () => "weiter" },
      notes: [],
    });
    const offers = buyer.prompts
      .map((p) => JSON.parse(p.slice(p.indexOf("{"))) as { kind: string; offerEuros: number | null; tactic: string | null })
      .filter((p) => p.kind === "offer");
    console.log("    Andrey2 neu:", offers.map((p) => `${p.offerEuros} € (${p.tactic})`).join(" → "));
    const prices = offers.map((p) => p.offerEuros as number);
    // never two holds in a row before reaching the limit
    for (let k = 2; k < prices.length; k++) {
      if (prices[k] < 465) assert.ok(!(prices[k] === prices[k - 1] && prices[k - 1] === prices[k - 2]), `stuck at ${prices[k]}`);
    }
    const raises = prices.slice(1).map((p, k) => p - prices[k]).filter((d) => d > 0);
    assert.ok(raises.length >= 2, "several real concessions");
    for (let k = 1; k < raises.length - 1; k++) assert.ok(raises[k] <= raises[k - 1], "steps get smaller");
    assert.ok(prices.every((p) => p <= 465), "never above the limit");
    assert.ok(new Set(offers.map((p) => p.tactic)).size >= 5, "varied arguments");
  });

  it("asks open questions and labels feelings when the seller stands firm", () => {
    assert.equal(chooseTactic({ ...base, phase: "hold", used: [] }), "calibrated");
    assert.match(tacticHint("calibrated", { competitorEuros: null, marketEuros: null }), /\?/);
    assert.match(tacticHint("label", { competitorEuros: null, marketEuros: null }), /klingt|scheint|wirkt/i);
  });
});

import { buildBuyerPrompt } from "./phrase.ts";
import type { BuyerMove } from "./policy.ts";

describe("payment terms are not repeated in every message", () => {
  const offer = (tactic: "calibrated" | "final"): BuyerMove =>
    ({ type: "offer", cents: 44_600, citeMarketCents: null, competitorCents: null, facts: ["Abholung oder PayLivery."], tactic });
  const ctx = { sellerText: "550", listingTitle: "PS5", askingCents: 60_000 };
  it("says how it pays in the first message and in the last offer only", () => {
    assert.deepEqual(buildBuyerPrompt(offer("calibrated"), { ...ctx, discloseAssistant: true }).facts, ["Abholung oder PayLivery."]);
    assert.deepEqual(buildBuyerPrompt(offer("calibrated"), { ...ctx, discloseAssistant: false }).facts, []);
    assert.deepEqual(buildBuyerPrompt(offer("final"), { ...ctx, discloseAssistant: false }).facts, ["Abholung oder PayLivery."]);
  });
});

import { decideBuyerMove } from "./policy.ts";

describe("the market is only an argument while the seller is above it", () => {
  it("does not cite 550 € comparables once the seller already asks 520 €", () => {
    const move = decideBuyerMove({
      askingCents: 60_000, marketCents: 55_000, budgetCents: 48_000, targetCents: null, risk: "low",
      offersSent: 3, maxRounds: 8, lastOfferCents: 45_500, sellerAskCents: 52_000, sellerText: "Ich kann auf 520 € gehen.",
      questionsAsked: 0, askedTopics: [], userTimedOut: false, competitorCents: null, facts: [],
      holdsUsed: 1, tacticsUsed: ["empathy", "reciprocity", "convenience", "calibrated"], sellerMoved: true,
    });
    assert.equal(move.type, "offer");
    if (move.type === "offer") {
      assert.notEqual(move.tactic, "market");
      assert.equal(move.citeMarketCents, null);
    }
  });
});

import { fallbackMessage, messageIsSendAllowed } from "./phrase.ts";

describe("never promises that you pick the item up – you did not decide that", () => {
  const PICKUP = /abhol|\bhol\w*\b.{0,30}\bab\b|vorbei|hinfahr/i;
  const prompt = buildBuyerPrompt(
    { type: "offer", cents: 44_600, citeMarketCents: null, competitorCents: null, facts: [] },
    { discloseAssistant: false, sellerText: "550", listingTitle: "PS5", askingCents: 60_000 },
  );
  const allowed = [44_600, 60_000];

  it("a message that promises a pickup is not sent", () => {
    for (const t of ["Ich biete 446 € und hole sie heute noch ab.", "446 €, ich komme gern vorbei.", "Für 446 € kann ich sie gleich abholen.", "446 € bei Abholung."]) {
      assert.equal(messageIsSendAllowed(t, prompt, 48_000, allowed), false, t);
    }
    assert.equal(messageIsSendAllowed("Ich biete 446 €, Zahlung bei Übergabe oder über PayLivery.", prompt, 48_000, allowed), true);
  });

  it("no hint, payment note or fixed sentence talks about picking up", async () => {
    for (const t of ["rapport", "market", "empathy", "reciprocity", "convenience", "bundle", "best_price", "alternatives", "calibrated", "label", "conditional", "no_question", "final", "door_open"] as const) {
      assert.doesNotMatch(tacticHint(t, { competitorEuros: 480, marketEuros: 550 }), PICKUP, t);
    }
    assert.doesNotMatch(fallbackMessage(prompt), PICKUP);
    for (const listing of [simListing("p1"), { ...simListing("p2"), paylivery: false }, { ...simListing("p3"), pickupOnly: true }]) {
      const buyer = cooperativeBuyerModel();
      await runNegotiations({
        listings: [listing],
        sellers: [{ async respond(_t, offer) { return { message: "Passt.", askCents: offer ?? 40_000, intent: "accept" }; } }],
        budgetCents: 48_000,
        targetCents: null,
        buyerModel: buyer,
        user: { ask: async () => "weiter" },
        notes: [],
      });
      const facts = (JSON.parse(buyer.prompts[0].slice(buyer.prompts[0].indexOf("{"))) as { facts: string[] }).facts;
      assert.ok(facts.length > 0, "the payment terms are still said");
      for (const f of facts) assert.doesNotMatch(f, PICKUP, f);
    }
  });
});

import { leverageFrom } from "./leverage.ts";

describe("arguments from the listing itself", () => {
  const steck = { variant: "", condition: "", flaws: [] as string[], included: [] as string[], receipt: "unklar" as const, questions: [], verdict: "ok" as const, rejectReason: null, wishesMet: [] };
  const firm: SellerHandle = { async respond() { return { message: "550.", askCents: 55_000, intent: "counter" }; } };
  const hintsOf = async (leverage: string[] | undefined) => {
    const buyer = cooperativeBuyerModel();
    await runNegotiations({
      listings: [{ ...simListing("lv"), priceCents: 60_000, marketPriceCents: 55_000, ...(leverage ? { leverage } : {}) }],
      sellers: [firm], budgetCents: 48_000, targetCents: null, buyerModel: buyer, user: { ask: async () => "weiter" }, notes: [],
    });
    return buyer.prompts
      .map((p) => JSON.parse(p.slice(p.indexOf("{"))) as { tactic: string | null; tacticHint: string | null })
      .filter((p) => p.tactic === "condition")
      .map((p) => p.tacticHint ?? "");
  };

  it("takes real flaws and a missing receipt from the Steckbrief – nothing invented", () => {
    assert.deepEqual(leverageFrom(undefined), []);
    assert.deepEqual(leverageFrom({ ...steck, flaws: ["Kratzer am Gehäuse"], receipt: "nein" }), ["Kratzer am Gehäuse", "keine Rechnung mehr dabei"]);
    assert.deepEqual(leverageFrom({ ...steck, receipt: "ja" }), []);
  });

  it("argues with each of those points in the negotiation", async () => {
    const hints = await hintsOf(["Kratzer am Gehäuse", "keine Rechnung mehr dabei"]);
    assert.ok(hints.some((h) => h.includes("Kratzer am Gehäuse")), hints.join(" | "));
    assert.ok(hints.some((h) => h.includes("keine Rechnung mehr dabei")), hints.join(" | "));
  });

  it("without points from the listing it never argues with a flaw", async () => {
    assert.deepEqual(await hintsOf(undefined), []);
  });
});

import { buyerSystemPrompt } from "./phrase.ts";
import { acceptsInText } from "./worker/reply.ts";
import { detectScam } from "./signals.ts";

describe("English for the international demo, German for real willhaben sellers", () => {
  it("writes English in the demo modes and German by default", async () => {
    assert.match(buyerSystemPrompt("en"), /English/);
    assert.match(buyerSystemPrompt(), /German/);
    const buyer = cooperativeBuyerModel();
    await runNegotiations({
      listings: [simListing("en")],
      sellers: [{ async respond(_t, offer) { return { message: "Deal!", askCents: offer ?? 40_000, intent: "accept" }; } }],
      budgetCents: 48_000, targetCents: null, buyerModel: buyer, user: { ask: async () => "go on" }, notes: [], lang: "en",
    });
    assert.match(buyer.prompts[0], /Write one short English message/);
    assert.match(buyer.prompts[0], /Payment/);
    assert.match(fallbackMessage(prompt0(), "en"), /AI assistant/);
  });

  it("understands English yeses and English scams", () => {
    assert.equal(acceptsInText("Deal!"), true);
    assert.equal(acceptsInText("Sounds good"), true);
    assert.equal(acceptsInText("No, too low"), false);
    assert.equal(detectScam("Please pay in advance, then I ship it."), true);
  });
});

function prompt0() {
  return buildBuyerPrompt(
    { type: "offer", cents: 36_000, citeMarketCents: null, competitorCents: null, facts: [] },
    { discloseAssistant: true, sellerText: "", listingTitle: "PS5", askingCents: 40_000 },
  );
}

describe("the opening never contradicts the market it cites", () => {
  it("an overpriced listing (500 € asked, comparables around 380 €) opens under the market, not at 401 €", () => {
    const open = openingOfferCents({ askingCents: 50_000, marketCents: 38_000, budgetCents: 45_000, targetCents: null });
    assert.ok(open !== null && open <= 34_900 && open >= 30_000, `opening ${open}`);
  });
});
