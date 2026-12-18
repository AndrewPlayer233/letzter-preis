/**
 * Seller-facing text that names the budget is rejected, never masked.
 * "•••" is only for the dashboard and the log. Listing prices and prices the
 * seller already stated stay visible, even when they equal the budget.
 */

export function mentionsBudgetLeak(text: string, budgetCents: number, allowedCents: number[]): boolean {
  if (/\bBudget\b/i.test(text)) return true;
  const budgetIsVisible = allowedCents.some((cents) => cents === budgetCents);
  if (budgetIsVisible) return false;
  if (budgetCents % 100 !== 0) return false;
  const euros = String(budgetCents / 100);
  const re = new RegExp(`(?<![\\d.])${euros}(?:[.,]00)?(?!\\d)`);
  return re.test(text);
}

export type PiiKind = "email" | "phone" | "url" | "name";

export function detectPii(text: string): boolean {
  return redactPii(text).removed.length > 0;
}

export function redactPii(text: string): { text: string; removed: PiiKind[] } {
  const removed = new Set<PiiKind>();
  let next = text;
  next = next.replace(/https?:\/\/\S+/gi, () => {
    removed.add("url");
    return "";
  });
  next = next.replace(/\bwww\.\S+/gi, () => {
    removed.add("url");
    return "";
  });
  next = next.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, () => {
    removed.add("email");
    return "";
  });
  next = next.replace(/(?:\+43|\+49|0043|0049|0)\d[\d\s/()-]{6,}\d/g, () => {
    removed.add("phone");
    return "";
  });
  next = next.replace(
    /\b(mein name ist|ich hei(?:s|ß)e|mfg|lg|vg)\s+[A-ZÄÖÜ][a-zäöü]+(?:\s+[A-ZÄÖÜ][a-zäöü]+)?/gi,
    () => {
      removed.add("name");
      return "";
    },
  );
  next = next.replace(/[ \t]{2,}/g, " ").replace(/\s+([,.])/g, "$1").trim();
  return { text: next, removed: [...removed] };
}

/** Log and dashboard only. Do not run this on a message to a seller. */
export function formatBudgetForLog(): string {
  return "•••";
}

export function redactLogFields(fields: Record<string, string>): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (key === "budget" || key === "budgetCents" || key === "budgetEuros") next[key] = "•••";
    else next[key] = value;
  }
  return next;
}
