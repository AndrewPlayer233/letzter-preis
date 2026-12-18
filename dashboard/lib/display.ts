// Shared bits for showing listings.

export const euro = (n: number | null) => (n === null ? "Price on request" : `${n.toLocaleString("de-AT")} €`);

export const SAFETY_STYLE: Record<string, string> = {
  sicher: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  okay: "bg-amber-50 text-amber-700 ring-amber-200",
  riskant: "bg-rose-50 text-rose-700 ring-rose-200",
  safe: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  risky: "bg-rose-50 text-rose-700 ring-rose-200",
};

// The agent rates safety in German; this is how the label reads on screen.
const SAFETY_TEXT: Record<string, string> = { sicher: "safe", okay: "okay", riskant: "risky" };
export const safetyText = (label: string) => SAFETY_TEXT[label] ?? label;
