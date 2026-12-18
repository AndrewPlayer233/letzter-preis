import { formatEuro } from "./money.ts";
import { formatBudgetForLog } from "./redact.ts";
import type { NegotiationResult } from "./loop.ts";

export function formatSimHeader(input: { title: string; askingCents: number }): string {
  return [
    "Letzter Preis — simulation",
    `Listing: ${input.title}`,
    `Asking price: ${formatEuro(input.askingCents)}`,
    `Budget: ${formatBudgetForLog()}`,
  ].join("\n");
}

export function formatSimulation(input: {
  title: string;
  askingCents: number;
  runs: Array<{ label: string; result: NegotiationResult }>;
}): string {
  const sections = input.runs.map(({ label, result }) => {
    const lines = result.lines.map((line) => `${line.role === "buyer" ? "Buyer" : "Seller"}: ${line.text}`);
    const ending =
      result.outcome === "accepted" && result.agreedCents !== null
        ? `Outcome: accepted at ${formatEuro(result.agreedCents)}`
        : `Outcome: ${result.outcome}${result.walkReason ? ` (${result.walkReason})` : ""}`;
    return [`== ${label} ==`, ...lines, ending].join("\n");
  });
  return [formatSimHeader(input), "", ...sections].join("\n\n");
}
