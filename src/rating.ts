// Safety rating for the ranking, from what the willhaben search already shows.
// The rules for sorting listings out come from Grok Build's evaluateListing();
// the points are plain code – Grok never judges prices or safety.
import type { Steckbrief } from "./check.ts";
import { evaluateListing, type SkipReason } from "./listing.ts";
import type { ListingDetail } from "./willhaben/detail.ts";

export type RatableHit = {
  adId: string;
  title: string;
  price: number | null;
  isPrivate: boolean;
  paylivery: boolean;
  photoCount: number;
  /** From the listing page, once the agent has read it. */
  detail?: Pick<ListingDetail, "memberSince" | "activeAds" | "description" | "reserved">;
  /** Grok's reading of the listing text. */
  steckbrief?: Steckbrief;
};

export type SafetyLabel = "sicher" | "okay" | "riskant";

export type Rating = {
  adId: string;
  /** 0–100, higher is safer. */
  safety: number;
  label: SafetyLabel;
  reasons: string[];
  /** Why the listing is sorted out, or null if it is a real candidate. */
  skip: string | null;
};

const BASE = 60;
const MIN_COMPARABLES = 5;

const ACCESSORY =
  /\b(controller|dualsense|headset|spiele?|games?|halter|ladestation|hülle|huelle|skin|cover|fernbedienung|kamera|lenkrad|portal|vr2?|ständer|staender|tasche)\b/i;
const CONSOLE =
  /\b(konsolen?|console|digital edition|disc edition|standard edition|slim|\d+\s*(gb|tb)|laufwerk|bundle|inkl\.?|mit \d)\b/i;

// Things that name the console only because they fit it ("Faceplates für die PS5 Digital Edition").
const FITS_A_CONSOLE = /\b(faceplates?|videospiel)\b|\bfür\s+(die\s+)?(sony\s+)?(playstation|ps)\s*\d/i;

/** "Spiele ps5" or "DualSense Controller" – things for the console, not the console. */
export function isAccessoryOnly(title: string): boolean {
  if (FITS_A_CONSOLE.test(title)) return true;
  return ACCESSORY.test(title) && !CONSOLE.test(title);
}

/**
 * Which candidates to read closely first: the ones whose price is closest to the budget
 * (or, without one, to the market price) – real offers before 5 € games.
 */
export function pickForReading<T extends { price: number | null; skip: string | null }>(
  items: readonly T[],
  budget: number | undefined,
  limit: number,
): T[] {
  const candidates = items.filter((i) => !i.skip);
  const prices = candidates.map((i) => i.price).filter((p): p is number => p !== null).sort((a, b) => a - b);
  const target = budget ?? prices[Math.floor(prices.length / 2)] ?? 0;
  const distance = (i: T) => (i.price === null ? Infinity : Math.abs(i.price - target));
  return [...candidates].sort((a, b) => distance(a) - distance(b) || (a.price ?? 0) - (b.price ?? 0)).slice(0, limit);
}

const SKIP_TEXT: Record<SkipReason, string> = {
  defective: "Defective per the title",
  reserved: "Reserved",
  locked: "Online ban",
  "wrong-product": "Accessory, not a console",
  "scam-listing": "Prepayment or bank transfer only",
};

function median(values: number[]): number | null {
  if (values.length < MIN_COMPARABLES) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

const GAME = /\b(spiele?|games?|videospiel)\b|\bfür\s+(die\s+)?(sony\s+)?(playstation|ps)\s*\d/i;
const CONSOLE_WANTED = /\b(ps\d|playstation|xbox|switch|konsole|console|wii|gameboy)\b/i;

/** "Game, not a console" or "Accessory, not a console" – what the listing is instead of the main item. */
const GEAR =
  /\b(controller|dualsense|headset|halter|ladestation|hülle|huelle|skin|cover|faceplates?|fernbedienung|kamera|lenkrad|portal|vr2?|ständer|staender|tasche)\b/i;

function notTheItem(title: string, query: string): string {
  const what = CONSOLE_WANTED.test(query) ? "not a console" : "not the wanted item";
  if (GEAR.test(title)) return `Accessory, ${what}`; // a wheel "für PS5" is gear, not a game
  return GAME.test(title) ? `Game, ${what}` : `Accessory, ${what}`;
}

function skipFor(hit: RatableHit, query: string, grokSkip: SkipReason | null): string | null {
  const wantsPro = /\bpro\b/i.test(query);
  const wantsAccessory = ACCESSORY.test(query);
  if (grokSkip === "wrong-product") {
    const isPro = /\bpro\b/i.test(hit.title);
    if (isPro && !wantsPro) return "PS5 Pro instead of PS5";
    if (!isPro && !wantsAccessory) return notTheItem(hit.title, query);
    return null;
  }
  if (grokSkip) return SKIP_TEXT[grokSkip];
  if (!wantsAccessory && isAccessoryOnly(hit.title)) return notTheItem(hit.title, query);
  return null;
}

const clamp = (n: number) => Math.max(0, Math.min(100, n));
const labelFor = (n: number): SafetyLabel => (n >= 75 ? "sicher" : n >= 50 ? "okay" : "riskant");

export function rateHits(hits: readonly RatableHit[], query: string, today = new Date().toISOString().slice(0, 10)): Rating[] {
  const evaluate = (h: RatableHit, marketPrice: number | null) =>
    evaluateListing({
      id: h.adId,
      title: h.title,
      description: h.detail?.description ?? "",
      condition: "",
      priceCents: (h.price ?? 0) * 100,
      // no market price (or no price at all): no price warning
      marketPriceCents: h.price !== null && marketPrice !== null ? marketPrice * 100 : 0,
      memberSince: h.detail?.memberSince ?? "2000-01-01", // unknown until the listing page is read
      adCount: h.detail?.activeAds ?? 0,
      sellerKind: h.isPrivate ? "private" : "dealer",
      paylivery: h.paylivery,
      pickupOnly: false,
      shippingOnlyBankTransfer: false,
      photoCount: h.photoCount,
      reserved: h.detail?.reserved ?? false,
      onlineLocked: false,
      now: today,
    });

  // The market: prices of the real candidates only (no accessories, no defects).
  const first = hits.map((h) => {
    let skip = skipFor(h, query, evaluate(h, null).skipReason);
    if (!skip && h.steckbrief?.verdict === "reject") {
      skip = `Per description: ${h.steckbrief.rejectReason ?? "doesn't fit"}`;
    }
    return { h, skip };
  });
  const market = median(first.filter((x) => !x.skip && x.h.price !== null).map((x) => x.h.price as number));

  return first.map(({ h, skip }) => {
    const { warnings } = evaluate(h, market);
    const reasons: string[] = [];
    let score = BASE;
    if (h.paylivery) {
      score += 20;
      reasons.push("Buyer protection via PayLivery");
    }
    if (!h.isPrivate) {
      score += 10;
      reasons.push("Dealer (warranty)");
    }
    if (warnings.includes("no-photos")) {
      score -= 25;
      reasons.push("No photos");
    } else if (h.photoCount >= 3) {
      score += 10;
      reasons.push(`${h.photoCount} photos`);
    }
    if (warnings.includes("price-below-60")) {
      score -= 35;
      reasons.push("Suspiciously cheap (under 60 % of the market price)");
    }
    const since = h.detail?.memberSince;
    if (since && warnings.includes("new-account")) {
      score -= 20;
      reasons.push(`New account (since ${since.slice(8, 10)}.${since.slice(5, 7)}.${since.slice(0, 4)})`);
    } else if (since && Date.parse(today) - Date.parse(since) >= 2 * 365 * 86_400_000) {
      score += 5;
      reasons.push(`Member since ${since.slice(0, 4)}`);
    }
    if (h.isPrivate && warnings.includes("too-many-ads")) {
      score -= 10;
      reasons.push(`Many ads (${h.detail?.activeAds}) for a private seller`);
    }
    const sb = h.steckbrief;
    if (sb?.receipt === "ja") {
      score += 5;
      reasons.push("Receipt/warranty per the text");
    }
    const met = sb?.wishesMet ?? [];
    if (met.length > 0) {
      score += Math.min(10, met.length * 5);
      reasons.push(`Wish met: ${met.join(", ")}`);
    }
    // A scratch that is only cosmetic is no flaw (Grok marks it "cosmetic only"; older readings "nur optisch").
    const flaws = (sb?.flaws ?? []).filter((f) => !/cosmetic only|nur optisch/i.test(f));
    if (flaws.length > 0) {
      score -= Math.min(20, flaws.length * 10);
      reasons.push(`Flaws: ${flaws.join(", ")}`);
    }
    const safety = skip ? Math.min(clamp(score), 15) : clamp(score);
    return { adId: h.adId, safety, label: labelFor(safety), reasons, skip };
  });
}
