// Safety rating for the ranking, from what the willhaben search already shows.
// The rules for sorting listings out come from Grok Build's evaluateListing();
// the points are plain code – Grok never judges prices or safety.
import { evaluateListing, type SkipReason } from "./listing.ts";

export type RatableHit = {
  adId: string;
  title: string;
  price: number | null;
  isPrivate: boolean;
  paylivery: boolean;
  photoCount: number;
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

/** "Spiele ps5" or "DualSense Controller" – things for the console, not the console. */
export function isAccessoryOnly(title: string): boolean {
  return ACCESSORY.test(title) && !CONSOLE.test(title);
}

const SKIP_TEXT: Record<SkipReason, string> = {
  defective: "Laut Titel defekt",
  reserved: "Reserviert",
  locked: "Onlinesperre",
  "wrong-product": "Zubehör, keine Konsole",
  "scam-listing": "Vorkasse oder nur Überweisung",
};

function median(values: number[]): number | null {
  if (values.length < MIN_COMPARABLES) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

function skipFor(hit: RatableHit, query: string, grokSkip: SkipReason | null): string | null {
  const wantsPro = /\bpro\b/i.test(query);
  const wantsAccessory = ACCESSORY.test(query);
  if (grokSkip === "wrong-product") {
    const isPro = /\bpro\b/i.test(hit.title);
    if (isPro && !wantsPro) return "PS5 Pro statt PS5";
    if (!isPro && !wantsAccessory) return SKIP_TEXT["wrong-product"];
    return null;
  }
  if (grokSkip) return SKIP_TEXT[grokSkip];
  if (!wantsAccessory && isAccessoryOnly(hit.title)) return SKIP_TEXT["wrong-product"];
  return null;
}

const clamp = (n: number) => Math.max(0, Math.min(100, n));
const labelFor = (n: number): SafetyLabel => (n >= 75 ? "sicher" : n >= 50 ? "okay" : "riskant");

export function rateHits(hits: readonly RatableHit[], query: string, today = new Date().toISOString().slice(0, 10)): Rating[] {
  const evaluate = (h: RatableHit, marketPrice: number | null) =>
    evaluateListing({
      id: h.adId,
      title: h.title,
      description: "", // read on the detail page in the next step
      condition: "",
      priceCents: (h.price ?? 0) * 100,
      // no market price (or no price at all): no price warning
      marketPriceCents: h.price !== null && marketPrice !== null ? marketPrice * 100 : 0,
      memberSince: "2000-01-01", // account age comes from the detail page, not the search
      adCount: 0,
      sellerKind: h.isPrivate ? "private" : "dealer",
      paylivery: h.paylivery,
      pickupOnly: false,
      shippingOnlyBankTransfer: false,
      photoCount: h.photoCount,
      reserved: false,
      onlineLocked: false,
      now: today,
    });

  // The market: prices of the real candidates only (no accessories, no defects).
  const first = hits.map((h) => ({ h, skip: skipFor(h, query, evaluate(h, null).skipReason) }));
  const market = median(first.filter((x) => !x.skip && x.h.price !== null).map((x) => x.h.price as number));

  return first.map(({ h, skip }) => {
    const { warnings } = evaluate(h, market);
    const reasons: string[] = [];
    let score = BASE;
    if (h.paylivery) {
      score += 20;
      reasons.push("Käuferschutz über PayLivery");
    }
    if (!h.isPrivate) {
      score += 10;
      reasons.push("Händler (Gewährleistung)");
    }
    if (warnings.includes("no-photos")) {
      score -= 25;
      reasons.push("Keine Fotos");
    } else if (h.photoCount >= 3) {
      score += 10;
      reasons.push(`${h.photoCount} Fotos`);
    }
    if (warnings.includes("price-below-60")) {
      score -= 35;
      reasons.push("Verdächtig günstig (unter 60 % vom Marktpreis)");
    }
    const safety = skip ? Math.min(clamp(score), 15) : clamp(score);
    return { adId: h.adId, safety, label: labelFor(safety), reasons, skip };
  });
}
