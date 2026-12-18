import type { Risk } from "./policy.ts";

export type ListingInput = {
  id: string;
  title: string;
  description: string;
  condition: string;
  priceCents: number;
  marketPriceCents: number;
  /** ISO date, YYYY-MM-DD. Account age is judged only from this and `now`. */
  memberSince: string;
  adCount: number;
  sellerKind: "private" | "dealer";
  paylivery: boolean;
  pickupOnly: boolean;
  shippingOnlyBankTransfer: boolean;
  photoCount: number;
  reserved: boolean;
  onlineLocked: boolean;
  /** ISO date the check runs on, so tests stay fixed. */
  now: string;
  /** Real points from the description that speak for a lower price (see leverage.ts). */
  leverage?: string[];
};

export type SkipReason = "defective" | "reserved" | "locked" | "wrong-product" | "scam-listing";

export type ListingWarning = "new-account" | "price-below-60" | "no-photos" | "too-many-ads";

export type ListingEvaluation = {
  decision: "negotiate" | "skip";
  skipReason: SkipReason | null;
  warnings: ListingWarning[];
  risk: Risk;
  /** Pickup only is a normal, safe way to buy. It never raises risk. */
  pickupOnlyIsFine: true;
};

const NEW_ACCOUNT_DAYS = 60;
const TOO_MANY_ADS = 25;

function daysBetween(laterIso: string, earlierIso: string): number {
  const later = Date.parse(`${laterIso}T00:00:00Z`);
  const earlier = Date.parse(`${earlierIso}T00:00:00Z`);
  return Math.round((later - earlier) / 86_400_000);
}

export function isWrongProduct(listing: Pick<ListingInput, "title" | "description">): boolean {
  const title = listing.title.trim();
  if (/\bps5\s*pro\b/i.test(title) || /\bplaystation\s*5\s*pro\b/i.test(title)) return true;
  if (/^(controller|dualsense|ladestation|headset|spiel|hülle|hulle|zubehör)\b/i.test(title)) return true;
  const blob = `${title} ${listing.description}`;
  const onlyAccessory = /\b(nur der controller|nur controller|einzelner controller|ohne konsole)\b/i.test(blob);
  return onlyAccessory;
}

function isDefective(listing: ListingInput): boolean {
  const blob = `${listing.title}\n${listing.condition}\n${listing.description}`;
  return /\b(defekt|kaputt|funktioniert nicht|ersatzteil|nur für teile|nur fuer teile)\b/i.test(blob);
}

export function evaluateListing(listing: ListingInput): ListingEvaluation {
  const warnings: ListingWarning[] = [];
  const ageDays = daysBetween(listing.now, listing.memberSince);
  if (ageDays < NEW_ACCOUNT_DAYS) warnings.push("new-account");
  if (listing.priceCents * 10 < listing.marketPriceCents * 6) warnings.push("price-below-60");
  if (listing.photoCount === 0) warnings.push("no-photos");
  if (listing.adCount >= TOO_MANY_ADS) warnings.push("too-many-ads");

  let skipReason: SkipReason | null = null;
  if (listing.shippingOnlyBankTransfer || detectListingScam(listing)) skipReason = "scam-listing";
  else if (listing.reserved || /\breserviert\b/i.test(`${listing.title} ${listing.description}`)) skipReason = "reserved";
  else if (listing.onlineLocked || /onlinesperre|online-sperre|kontosperre/i.test(`${listing.title} ${listing.description} ${listing.condition}`)) {
    skipReason = "locked";
  } else if (isDefective(listing)) skipReason = "defective";
  else if (isWrongProduct(listing)) skipReason = "wrong-product";

  const risk: Risk = warnings.some((w) => w === "new-account" || w === "price-below-60" || w === "no-photos")
    ? "high"
    : warnings.includes("too-many-ads")
      ? "medium"
      : "low";

  return {
    decision: skipReason ? "skip" : "negotiate",
    skipReason,
    warnings,
    risk,
    pickupOnlyIsFine: true,
  };
}

function detectListingScam(listing: ListingInput): boolean {
  const blob = `${listing.title}\n${listing.description}`.toLowerCase();
  if (blob.includes("vorkasse")) return true;
  const shippingOnly = blob.includes("nur versand");
  const bank = blob.includes("überweisung") || blob.includes("ueberweisung") || blob.includes("iban");
  return shippingOnly && bank;
}

export const USER_REPLY_TIMEOUT_MS = 120_000;

export type VariantDecision =
  | { type: "ready"; variant: string }
  | { type: "ask"; question: string }
  | { type: "wait" };

const BROADEST_VARIANT = "PS5 Slim und die ursprüngliche PS5";

/**
 * Ask which variant when the title does not say. After two minutes without an
 * answer, take the broadest choice that is still a standard PS5.
 */
export function resolveVariant(
  title: string,
  pending: { askedAt: number; answer: string | null } | null,
  now: number,
): VariantDecision {
  if (/\bslim\b/i.test(title)) return { type: "ready", variant: "PS5 Slim" };
  if (/\b(fat|ursprünglich|original|cfi-1)\b/i.test(title)) return { type: "ready", variant: "PS5" };
  if (/\bpro\b/i.test(title)) return { type: "ready", variant: "PS5 Pro" };
  if (pending?.answer && pending.answer.trim()) {
    return { type: "ready", variant: pending.answer.trim() };
  }
  if (pending && now - pending.askedAt >= USER_REPLY_TIMEOUT_MS) {
    return { type: "ready", variant: BROADEST_VARIANT };
  }
  if (pending) return { type: "wait" };
  return { type: "ask", question: "Slim oder die ursprüngliche PS5?" };
}
