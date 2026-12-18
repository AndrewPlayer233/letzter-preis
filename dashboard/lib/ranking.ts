// The ranking: real candidates only, sorted by price or by safety.

export type SortKey = "price" | "safety";
type Rankable = { price: number | null; safety?: number; skip?: string | null };

const byPrice = (a: Rankable, b: Rankable) => {
  if (a.price === null && b.price === null) return 0;
  if (a.price === null) return 1; // "Preis auf Anfrage" goes last
  if (b.price === null) return -1;
  return a.price - b.price;
};
const bySafety = (a: Rankable, b: Rankable) => (b.safety ?? 0) - (a.safety ?? 0);

export function rank<T extends Rankable>(items: readonly T[], by: SortKey): T[] {
  const candidates = items.filter((i) => !i.skip);
  return by === "price"
    ? [...candidates].sort((a, b) => byPrice(a, b) || bySafety(a, b))
    : [...candidates].sort((a, b) => bySafety(a, b) || byPrice(a, b));
}

export function sortedOut<T extends Rankable>(items: readonly T[]): T[] {
  return items.filter((i) => Boolean(i.skip));
}
