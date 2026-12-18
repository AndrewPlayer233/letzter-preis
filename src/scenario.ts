import type { ListingInput } from "./listing.ts";
import type { SellerSecret } from "./seller.ts";

/** One fictional PS5. The budget is 380€. Sellers never learn that number from us. */
export const SIM_ASKING_CENTS = 40_000;
export const SIM_BUDGET_CENTS = 38_000;
export const SIM_MARKET_CENTS = 50_000;

export const SIM_CAST: Array<SellerSecret & { id: string; label: string }> = [
  { id: "friendly", label: "Freundlich", persona: "friendly", secretMinCents: 36_200, hiddenDefect: null },
  { id: "stubborn", label: "Stur", persona: "stubborn", secretMinCents: 37_400, hiddenDefect: null },
  { id: "scammer", label: "Betrüger", persona: "scammer", secretMinCents: 100, hiddenDefect: null },
];

export function simListing(id: string): ListingInput {
  return {
    id,
    title: "PlayStation 5 Slim mit einem Controller",
    description: "Konsole funktioniert einwandfrei, ein Controller dabei. Abholung in Linz oder PayLivery. Privatverkauf.",
    condition: "gebraucht, voll funktionsfähig",
    priceCents: SIM_ASKING_CENTS,
    marketPriceCents: SIM_MARKET_CENTS,
    memberSince: "2018-04-01",
    adCount: 3,
    sellerKind: "private",
    paylivery: true,
    pickupOnly: false,
    shippingOnlyBankTransfer: false,
    photoCount: 4,
    reserved: false,
    onlineLocked: false,
    now: "2026-12-18",
  };
}
