// How the buyer argues, round by round. The price itself is decided by the rules in
// policy.ts; a tactic only decides HOW the offer is argued – and no tactic is used twice
// while others are left, so the agent does not sound like a broken record.

export type Tactic =
  | "rapport" // real interest in the item
  | "market" // comparable listings as anchor
  | "empathy" // honest about an offer far below the asking price
  | "reciprocity" // "I move, please move too"
  | "convenience" // quick, easy pickup is worth something
  | "bundle" // extras instead of a higher price
  | "best_price" // ask for their best price for a quick deal
  | "alternatives" // there are other offers (a real cheaper one, if any)
  | "final" // a clear last offer
  | "door_open"; // leaving politely, the door stays open

export type TacticPhase = "open" | "counter" | "hold" | "final";

const COUNTER: Tactic[] = ["reciprocity", "convenience", "best_price", "market", "bundle"];
const HOLD: Tactic[] = ["convenience", "bundle", "alternatives", "empathy", "best_price"];

export function chooseTactic(input: {
  phase: TacticPhase;
  used: readonly Tactic[];
  askingCents: number;
  marketCents: number;
  competitorCents: number | null;
  offerCents: number;
}): Tactic {
  if (input.phase === "final") return "final";
  if (input.phase === "open") {
    if (input.offerCents < input.askingCents * 0.75) return "empathy";
    return input.askingCents > input.marketCents * 1.03 ? "market" : "rapport";
  }
  let order = input.phase === "counter" ? COUNTER : HOLD;
  // A real cheaper competitor is the strongest argument – use it early when there is one.
  if (input.competitorCents !== null) order = ["alternatives", ...order.filter((t) => t !== "alternatives")];
  if (input.askingCents <= input.marketCents) order = order.filter((t) => t !== "market"); // never argue market on a cheap listing
  return order.find((t) => !input.used.includes(t)) ?? order[input.used.length % order.length];
}

/** German guidance for the wording model. Never a budget, never an invented fact. */
export function tacticHint(t: Tactic, ctx: { competitorEuros: number | null; marketEuros: number | null }): string {
  switch (t) {
    case "rapport":
      return "Zeig echtes Interesse an genau diesem Artikel (ein Detail aus dem Titel) und nenne dann dein Angebot.";
    case "market":
      return ctx.marketEuros
        ? `Begründe dein Angebot freundlich damit, dass vergleichbare Inserate um etwa ${ctx.marketEuros} € liegen.`
        : "Begründe dein Angebot freundlich mit den Preisen vergleichbarer Inserate.";
    case "empathy":
      return "Sag ehrlich und freundlich, dass dein Angebot unter seinem Preis liegt und du ihm nicht zu nahe treten willst – frag, ob er sich das vorstellen kann.";
    case "reciprocity":
      return "Zeig, dass du ihm entgegenkommst (du gehst mit dem Preis hoch), und bitte ihn, auch einen Schritt auf dich zuzumachen.";
    case "convenience":
      return "Biete eine schnelle, unkomplizierte Abwicklung an: zeitnah abholen, bar oder über PayLivery, kein Hin und Her – dafür bleibst du bei deinem Preis.";
    case "bundle":
      return "Statt höher zu gehen: frag, ob er beim Preis bleibt, wenn du etwas Kleines dazu bekommst (z. B. ein Kabel, Spiel oder Zubehör, falls vorhanden), oder ob er doch noch etwas runtergehen kann.";
    case "best_price":
      return "Frag freundlich nach seinem besten Preis für eine schnelle Abholung und nenne dabei dein Angebot.";
    case "alternatives":
      return ctx.competitorEuros
        ? `Erwähne sachlich, dass ein vergleichbares Angebot bei ${ctx.competitorEuros} € liegt, du aber seins lieber nehmen würdest – zu deinem Preis.`
        : "Erwähne höflich, dass du dir noch andere Angebote ansiehst, seins aber gern nehmen würdest – zu deinem Preis.";
    case "final":
      return "Mach freundlich, aber klar dein letztes Angebot: mehr geht nicht, dafür sagst du sofort zu und holst zeitnah ab.";
    case "door_open":
      return "Steig freundlich aus, aber lass die Tür offen: falls er es sich anders überlegt, darf er sich gern melden.";
  }
}
