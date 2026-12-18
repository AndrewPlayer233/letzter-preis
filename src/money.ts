/** Whole-euro money helpers. Amounts are integer cents. */

export function roundDownToEuro(cents: number): number {
  return Math.floor(cents / 100) * 100;
}

export function formatEuro(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const euros = Math.floor(abs / 100);
  const rest = abs % 100;
  const grouped = String(euros).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  if (rest === 0) return `${sign}${grouped} €`;
  return `${sign}${grouped},${String(rest).padStart(2, "0")} €`;
}

/**
 * Highest bid the buyer may make: budget minus 3%, and at least 5€ under the budget.
 * Accepting a seller's price may still go up to the budget itself.
 */
export function maxOfferCents(budgetCents: number): number {
  const percentGap = Math.round(budgetCents * 0.03);
  const gap = Math.max(percentGap, 500);
  return roundDownToEuro(budgetCents - gap);
}

/** Euro amounts written next to € or Euro. Thousands may use a dot. */
export function extractEuroAmounts(text: string): number[] {
  const found: number[] = [];
  const re = /(\d{1,3}(?:\.\d{3})+|\d+)(?:[.,](\d{1,2}))?\s*(?:€|euro)\b/gi;
  for (const match of text.matchAll(re)) {
    const whole = match[1].replace(/\./g, "");
    const frac = (match[2] ?? "00").padEnd(2, "0").slice(0, 2);
    found.push(Number(whole) * 100 + Number(frac));
  }
  return found;
}
