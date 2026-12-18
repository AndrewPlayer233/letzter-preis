// How the buyer argues, round by round. The price itself is decided by the rules in
// policy.ts; a tactic only decides HOW the offer is argued – and no tactic is used twice
// while others are left, so the agent does not sound like a broken record.
//
// Sources for the methods: Chris Voss / Mike Ackerman (calibrated questions, labels,
// "no"-oriented questions, shrinking steps, a precise last number with a non-monetary
// extra), Harvard PON / Malhotra (tie every concession to a counter-concession),
// and German classifieds practice (polite, quick pickup, market comparison, no
// "Was ist letzter Preis?").

export type Tactic =
  | "rapport" // real interest in the item
  | "market" // comparable listings as anchor
  | "empathy" // honest about an offer far below the asking price
  | "reciprocity" // the seller moved – we move too, a smaller step
  | "convenience" // quick, easy pickup is worth something
  | "bundle" // extras instead of a higher price
  | "best_price" // ask politely for their best price for a quick deal
  | "alternatives" // there are other offers (a real cheaper one, if any)
  | "calibrated" // open how/what question: let the seller solve the gap
  | "label" // name what the seller seems to feel, then hold
  | "conditional" // a small step only in exchange for one from the seller
  | "no_question" // a question that is easy to answer with "no" ("Wäre es abwegig …?")
  | "condition" // a real point from the seller's own description (flaw, no receipt)
  | "final" // a clear last offer: precise number plus a non-monetary extra
  | "door_open"; // leaving politely, the door stays open

/** open: first offer · counter: seller moved, we follow · hold: seller stood still, we hold
 *  · nudge: seller stood still again, we make a small conditional step · final: last offer */
export type TacticPhase = "open" | "counter" | "hold" | "nudge" | "final";

const COUNTER: Tactic[] = ["reciprocity", "convenience", "market", "best_price", "bundle", "label"];
const HOLD: Tactic[] = ["calibrated", "label", "bundle", "alternatives", "convenience", "empathy", "best_price"];
const NUDGE: Tactic[] = ["conditional", "no_question", "convenience", "bundle", "best_price"];

export function chooseTactic(input: {
  phase: TacticPhase;
  used: readonly Tactic[];
  askingCents: number;
  marketCents: number;
  competitorCents: number | null;
  offerCents: number;
  /** Points from the description not argued yet. */
  leverageLeft?: number;
}): Tactic {
  const leverage = input.leverageLeft ?? 0;
  if (input.phase === "final") return "final";
  if (input.phase === "open") {
    if (leverage > 0) return "condition"; // the strongest opening: a fact from their own listing
    if (input.offerCents < input.askingCents * 0.75) return "empathy";
    return input.askingCents > input.marketCents * 1.03 ? "market" : "rapport";
  }
  let order = input.phase === "counter" ? COUNTER : input.phase === "nudge" ? NUDGE : HOLD;
  // A real cheaper competitor is the strongest argument while holding – use it early when there is one.
  if (input.competitorCents !== null && input.phase === "hold") {
    order = ["alternatives", ...order.filter((t) => t !== "alternatives")];
  }
  if (input.askingCents <= input.marketCents) order = order.filter((t) => t !== "market"); // never argue market on a cheap listing
  // Each real point from the description is argued once, early – right after the phase's key move.
  if (leverage > 0 && input.phase !== "nudge") order = [order[0], "condition", ...order.slice(1)];
  const pick = order.find((t) => (t === "condition" ? leverage > 0 : !input.used.includes(t)));
  return pick ?? order[input.used.length % order.length];
}

/** German guidance for the wording model. Never a budget, never an invented fact. */
export function tacticHint(
  t: Tactic,
  ctx: { competitorEuros: number | null; marketEuros: number | null; argument?: string | null },
): string {
  switch (t) {
    case "rapport":
      return "Zeig echtes Interesse an genau diesem Artikel (ein Detail aus dem Titel) und nenne dann dein Angebot.";
    case "market":
      return ctx.marketEuros
        ? `Begründe dein Angebot freundlich damit, dass vergleichbare Inserate um etwa ${ctx.marketEuros} € liegen.`
        : "Begründe dein Angebot freundlich mit den Preisen vergleichbarer Inserate.";
    case "empathy":
      return "Sag ehrlich und freundlich, dass dein Angebot unter seinem Preis liegt und du ihm nicht zu nahe treten willst – frag, ob er sich das trotzdem vorstellen kann.";
    case "reciprocity":
      return "Bedank dich, dass er dir entgegenkommt, und geh auch einen Schritt hoch – sag klar, dass du dich ebenfalls bewegst (z. B. „Danke fürs Entgegenkommen, dann gehe ich auch hoch auf …“).";
    case "convenience":
      return "Biete eine schnelle, unkomplizierte Abwicklung an: du sagst sofort zu, kein Hin und Her, sichere Zahlung über PayLivery oder bei der Übergabe – das ist der Vorteil an deinem Angebot. Versprich dabei keine Fahrt und keinen Treffpunkt.";
    case "bundle":
      return "Statt höher zu gehen: frag, ob noch etwas Kleines dabei sein kann (z. B. ein Kabel, Spiel oder Zubehör, falls vorhanden), damit der Preis für dich passt.";
    case "best_price":
      return "Frag höflich (nicht „Was ist letzter Preis?“), was sein bester Preis wäre, wenn du sofort zusagst – und nenne dabei dein Angebot.";
    case "alternatives":
      return ctx.competitorEuros
        ? `Erwähne sachlich, dass ein vergleichbares Angebot bei ${ctx.competitorEuros} € liegt, du aber seins lieber nehmen würdest – zu deinem Preis.`
        : "Erwähne höflich, dass du dir noch andere Angebote ansiehst, seins aber gern nehmen würdest – zu deinem Preis.";
    case "calibrated":
      return "Bleib bei deinem Preis und stell eine offene Wie-/Was-Frage, damit er einen Weg vorschlägt – z. B. „Wie kommen wir da zusammen?“ oder „Was müsste passieren, damit du mir etwas entgegenkommst?“. Keine Ja/Nein-Frage.";
    case "label":
      return "Benenne freundlich, was er zu fühlen scheint – z. B. „Klingt, als hättest du gut auf sie aufgepasst“ oder „Scheint, als wäre dir ein fairer Preis wichtig – mir auch“ – und bleib dann ruhig bei deinem Preis.";
    case "conditional":
      return "Geh einen kleinen Schritt hoch, aber nur gegen einen Schritt von ihm – z. B. „Ich gehe auf … €, wenn du mir auch ein Stück entgegenkommst.“";
    case "no_question":
      return "Stell eine Frage, auf die er leicht Nein sagen kann – z. B. „Wäre es völlig abwegig, wenn wir uns bei … € einigen?“ oder „Spricht etwas dagegen, wenn wir uns gleich auf … € einigen?“";
    case "condition":
      return ctx.argument
        ? `Begründe dein Angebot sachlich und freundlich mit diesem Punkt aus seiner eigenen Beschreibung: „${ctx.argument}“ – nicht abwertend, nicht übertreiben, nichts dazuerfinden.`
        : "Begründe dein Angebot freundlich mit dem Zustand, so wie er im Inserat beschrieben ist – nichts dazuerfinden.";
    case "final":
      return "Mach freundlich, aber klar dein letztes Angebot mit genau dieser Zahl: mehr geht nicht, dafür sagst du sofort zu.";
    case "door_open":
      return "Steig freundlich aus, aber lass die Tür offen: falls er es sich anders überlegt, darf er sich gern melden.";
  }
}
