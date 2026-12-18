import type { Steckbrief } from "./check.ts";

/**
 * Real points from the listing that speak for a lower price – taken only from Grok's reading of
 * the seller's own description (the Steckbrief), never invented: flaws and a missing receipt.
 */
export function leverageFrom(s: Steckbrief | undefined): string[] {
  if (!s) return [];
  const out = s.flaws.map((f) => f.trim()).filter(Boolean).slice(0, 2);
  if (s.receipt === "nein") out.push("keine Rechnung mehr dabei");
  return out;
}
