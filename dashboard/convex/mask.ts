// Keeps the buyer's budget off the screen: amounts the user names in chat are shown as "•••".

const NUMBER = /\d{1,3}(?:[.\s]\d{3})+|\d+/g;
const MONEY =
  /€\s*(\d{1,3}(?:[.\s]\d{3})+|\d+)|(\d{1,3}(?:[.\s]\d{3})+|\d+)(?:,\d{1,2})?\s*(?:€|euros?\b|eur\b)/gi;

const normalize = (n: string) => n.replace(/[.\s]/g, "");

/** Money amounts in a text, normalized ("1.200 €" -> "1200"). */
export function moneyAmounts(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(MONEY)) found.add(normalize(m[1] ?? m[2]));
  return [...found];
}

/** Replaces every number that equals one of the amounts with "•••". */
export function maskAmounts(text: string, amounts: readonly string[]): string {
  if (amounts.length === 0) return text;
  return text.replace(NUMBER, (n) => (amounts.includes(normalize(n)) ? "•••" : n));
}
