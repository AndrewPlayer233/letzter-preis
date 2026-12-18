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
    for (const t of ["rapport", "market", "empathy", "reciprocity", "convenience", "bundle", "best_price", "alternatives", "final", "door_open"] as const) {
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
