import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isAccessoryOnly, pickForReading, rateHits, type RatableHit } from "./rating.ts";

const hit = (over: Partial<RatableHit> = {}): RatableHit => ({
  adId: over.adId ?? "1",
  title: "Sony PlayStation 5 Disc Edition",
  price: 450,
  isPrivate: true,
  paylivery: false,
  photoCount: 1,
  ...over,
});
const rateOne = (h: RatableHit, query = "ps5", others: RatableHit[] = []) => rateHits([h, ...others], query)[0];

describe("safety rating from the search data", () => {
  it("rewards buyer protection, a dealer and photos – with reasons", () => {
    const r = rateOne(hit({ paylivery: true, photoCount: 4 }));
    assert.equal(r.safety, 90);
    assert.equal(r.label, "sicher");
    assert.deepEqual(r.reasons, ["Buyer protection via PayLivery", "4 photos"]);
    const dealer = rateOne(hit({ isPrivate: false, photoCount: 3 }));
    assert.equal(dealer.safety, 80);
    assert.ok(dealer.reasons.includes("Dealer (warranty)"));
  });

  it("a plain private listing is okay, without photos it is risky", () => {
    assert.equal(rateOne(hit()).label, "okay");
    const none = rateOne(hit({ photoCount: 0 }));
    assert.equal(none.label, "riskant");
    assert.ok(none.reasons.includes("No photos"));
  });

  it("marks a price far below the market as suspicious (needs 5 comparable listings)", () => {
    const market = [500, 520, 480, 510, 490].map((price, i) => hit({ adId: `m${i}`, price }));
    const cheap = rateOne(hit({ adId: "cheap", price: 250 }), "ps5", market);
    assert.equal(cheap.label, "riskant");
    assert.ok(cheap.reasons.includes("Suspiciously cheap (under 60 % of the market price)"));
    assert.equal(rateOne(hit({ price: 250 })).label, "okay", "no market, no price warning");
  });

  it("sorts out what is not the product, using Grok Build's listing rules", () => {
    assert.equal(rateOne(hit({ title: "PS5 Disc defekt, schaltet nicht ein" })).skip, "Defective per the title");
    assert.equal(rateOne(hit({ title: "PS5 Pro neuwertig" })).skip, "PS5 Pro instead of PS5");
    assert.equal(rateOne(hit({ title: "PS5 reserviert" })).skip, "Reserved");
    assert.equal(rateOne(hit({ title: "PS5 mit Onlinesperre" })).skip, "Online ban");
    assert.equal(rateOne(hit({ title: "PS5 Pro neuwertig" }), "ps5 pro").skip, null);
  });

  it("knows accessories from consoles", () => {
    for (const t of ["Sony Playstation 5 PS 5 DualSense Wireless Controller", "Spiele ps5", "Ps4 + Ps5 spiele", "Ps5 Portal Remote Player"]) {
      assert.equal(isAccessoryOnly(t), true, t);
    }
    for (const t of ["PS5 Slim 1TB mit Laufwerk, 2 Controllern & 4 Spielen", "Ps5 Konsolen/GAMETIME", "Playstation 5 inkl. Ladestation", "Sony PlayStation 5 Digital Edition"]) {
      assert.equal(isAccessoryOnly(t), false, t);
    }
    assert.equal(rateOne(hit({ title: "Ps5 Controller AKTION" })).skip, "Accessory, not a console");
    assert.equal(rateOne(hit({ title: "Ps5 Controller AKTION" }), "ps5 controller").skip, null);
  });

  it("keeps the score between 0 and 100", () => {
    const worst = rateOne(hit({ photoCount: 0, price: 100 }), "ps5", [500, 520, 480, 510, 490].map((price, i) => hit({ adId: `m${i}`, price })));
    assert.ok(worst.safety >= 0 && worst.safety <= 100);
  });
});

describe("safety after reading the listing page", () => {
  const today = "2026-12-18";
  const steck = { variant: "PS5", condition: "gut", flaws: [] as string[], included: [], receipt: "unklar" as const, questions: [], verdict: "ok" as const, rejectReason: null, wishesMet: [] as string[] };

  it("a new account is risky, a long membership helps", () => {
    const fresh = rateHits([hit({ detail: { memberSince: "2026-12-01", activeAds: 1, description: "", reserved: false } })], "ps5", today)[0];
    assert.ok(fresh.reasons.includes("New account (since 01.12.2026)"));
    assert.equal(fresh.label, "riskant");
    const old = rateHits([hit({ detail: { memberSince: "2018-05-01", activeAds: 3, description: "", reserved: false } })], "ps5", today)[0];
    assert.ok(old.reasons.includes("Member since 2018"));
    assert.ok(old.safety > 60);
  });

  it("many ads from a private seller cost a little", () => {
    const many = rateHits([hit({ detail: { memberSince: "2020-01-01", activeAds: 40, description: "", reserved: false } })], "ps5", today)[0];
    assert.ok(many.reasons.includes("Many ads (40) for a private seller"));
  });

  it("uses Grok's reading: flaws cost, a receipt helps, a reject sorts out", () => {
    const flawed = rateHits([hit({ steckbrief: { ...steck, flaws: ["Laufwerk laut", "ohne Controller"], receipt: "ja" } })], "ps5", today)[0];
    assert.ok(flawed.reasons.includes("Flaws: Laufwerk laut, ohne Controller"));
    assert.ok(flawed.reasons.includes("Receipt/warranty per the text"));
    assert.equal(flawed.safety, 60 - 20 + 5);
    const scratch = rateHits([hit({ steckbrief: { ...steck, flaws: ["Kratzer (nur optisch)"] } })], "ps5", today)[0];
    assert.equal(scratch.safety, 60, "a scratch is no flaw");
    const cosmetic = rateHits([hit({ steckbrief: { ...steck, flaws: ["scratch (cosmetic only)"] } })], "ps5", today)[0];
    assert.equal(cosmetic.safety, 60, "a cosmetic scratch is no flaw");
    const reject = rateHits([hit({ steckbrief: { ...steck, verdict: "reject", rejectReason: "Laufwerk defekt" } })], "ps5", today)[0];
    assert.equal(reject.skip, "Per description: Laufwerk defekt");
  });

  it("the description feeds Grok Build's rules too (reserved, lock, defect)", () => {
    const r = rateHits([hit({ detail: { memberSince: "2020-01-01", activeAds: 2, description: "Leider mit Onlinesperre.", reserved: false } })], "ps5", today)[0];
    assert.equal(r.skip, "Online ban");
    const res = rateHits([hit({ detail: { memberSince: "2020-01-01", activeAds: 2, description: "", reserved: true } })], "ps5", today)[0];
    assert.equal(res.skip, "Reserved");
  });
});

describe("games and faceplates", () => {
  it("are accessories, even when the title names the console they fit", () => {
    for (const t of [
      "FIFA 2015 (2014) - Videospiel für PlayStation 4 / PS4 / PlayStation 5 / PS5",
      "Ishin - Like a Dragon (2023) für PlayStation 4 / PS4 / PlayStation 5 / PS5",
      "PS5 Digital Edition Faceplates Cosmic Red | Neuwertig | OVP",
    ]) {
      assert.equal(isAccessoryOnly(t), true, t);
    }
    assert.equal(isAccessoryOnly("PS5 Slim Digital Edition mit 2 Spielen"), false);
  });
});

describe("what to read first", () => {
  const c = (price: number | null, skip: string | null = null) => ({ adId: String(price), price, skip });
  const all = [c(5), c(10), c(25), c(500), c(545), c(575), c(590), c(650), c(700), c(40, "Accessory, not a console")];

  it("reads the listings closest to the budget first", () => {
    assert.deepEqual(pickForReading(all, 380, 4).map((x) => x.price), [500, 545, 575, 590]);
  });

  it("without a budget, the ones closest to the market price", () => {
    assert.deepEqual(pickForReading(all, undefined, 3).map((x) => x.price), [545, 575, 500]);
  });

  it("never reads sorted-out listings; no price goes last", () => {
    const picked = pickForReading([...all, c(null)], 380, 20);
    assert.equal(picked.some((x) => x.skip), false);
    assert.equal(picked.at(-1)?.price, null);
  });
});

describe("what a listing is instead of the main item", () => {
  it("names games and accessories correctly", () => {
    assert.equal(rateOne(hit({ title: "Spiele ps5" })).skip, "Game, not a console");
    assert.equal(rateOne(hit({ title: "FIFA 2015 - Videospiel für PlayStation 5" })).skip, "Game, not a console");
    assert.equal(rateOne(hit({ title: "Ps5 Controller AKTION" })).skip, "Accessory, not a console");
    assert.equal(rateOne(hit({ title: "Logitech G29 Lenkrad für PS5" })).skip, "Accessory, not a console");
    assert.equal(rateOne(hit({ title: "PS5 Kamera HD" })).skip, "Accessory, not a console");
  });

  it("a wish the listing fulfils is a plus, not a must", () => {
    const steck = { variant: "PS5", condition: "gut", flaws: [], included: ["2 Controller"], receipt: "unklar" as const, questions: [], verdict: "ok" as const, rejectReason: null, wishesMet: ["Controller dabei"] };
    const r = rateHits([hit({ steckbrief: steck })], "ps5", "2026-12-18")[0];
    assert.equal(r.safety, 65);
    assert.ok(r.reasons.includes("Wish met: Controller dabei"));
  });
});
