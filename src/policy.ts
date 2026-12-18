import { maxOfferCents, roundDownToEuro } from "./money.ts";
import { chooseTactic, type Tactic } from "./tactics.ts";
import {
  detectQuestionTrigger,
  detectScam,
  detectSeriousDefect,
  questionForTopic,
  type QuestionTopic,
} from "./signals.ts";

export type Risk = "low" | "medium" | "high";

export type WalkReason = "scam" | "defect" | "above-budget" | "timeout" | "insulting" | "risk";

export type BuyerMove =
  | {
      type: "offer";
      cents: number;
      citeMarketCents: number | null;
      competitorCents: number | null;
      facts: string[];
      /** How this offer is argued (see tactics.ts). */
      tactic?: Tactic;
    }
  | { type: "accept"; cents: number }
  | { type: "ask"; topic: QuestionTopic; question: string }
  | { type: "walk"; reason: WalkReason };

const FAIR_DISCOUNT = 0.1;
const EXPENSIVE_DISCOUNT = 0.15;
// Below 60 % of the asking price an offer would be an insult; between 60 and 75 % it is
// made, but said honestly (tactic "empathy").
const INSULT_FLOOR = 0.6;
/** At its highest price the agent holds this many rounds with other arguments before a final offer. */
export const HOLD_ROUNDS = 3;
/** Smaller raises than this jump straight to the highest offer. */
const MIN_STEP_CENTS = 300;
const SMALL_GAP_CENTS = 500;
const SMALL_GAP_RATIO = 0.02;
/** Near-budget prices need this many bids already sent before we say yes. */
const BIDS_BEFORE_NEAR_BUDGET = 2;

export function openingOfferCents(input: {
  askingCents: number;
  marketCents: number;
  budgetCents: number;
  targetCents: number | null;
}): number | null {
  const cap = maxOfferCents(input.budgetCents);
  const floor = roundDownToEuro(input.askingCents * INSULT_FLOOR);
  if (cap < floor) return null;
  const expensive = input.askingCents > input.marketCents;
  const discount = expensive ? EXPENSIVE_DISCOUNT : FAIR_DISCOUNT;
  let offer = roundDownToEuro(input.askingCents * (1 - discount));
  if (input.targetCents !== null) offer = Math.min(offer, roundDownToEuro(input.targetCents));
  offer = Math.min(offer, cap);
  if (offer < floor) return null;
  return offer;
}

export function counterOfferCents(lastOfferCents: number, capCents: number): number {
  if (lastOfferCents >= capCents) return capCents;
  const room = capCents - lastOfferCents;
  const step = Math.max(100, roundDownToEuro(room / 2));
  return Math.min(capCents, lastOfferCents + step);
}

/** Another seller's public price, and only when it is actually lower. */
export function competitorToCite(sellerAskCents: number, otherPublicCents: number[]): number | null {
  if (otherPublicCents.length === 0) return null;
  const best = Math.min(...otherPublicCents);
  return best < sellerAskCents ? best : null;
}

export function decideBuyerMove(input: {
  askingCents: number;
  marketCents: number;
  budgetCents: number;
  targetCents: number | null;
  risk: Risk;
  offersSent: number;
  maxRounds: number;
  lastOfferCents: number | null;
  sellerAskCents: number | null;
  sellerText: string;
  questionsAsked: number;
  askedTopics: QuestionTopic[];
  userTimedOut: boolean;
  competitorCents: number | null;
  facts: string[];
  /** Rounds the agent already held its price (no raise). */
  holdsUsed?: number;
  tacticsUsed?: Tactic[];
  /** Did the seller lower the price since our last offer? Without that, we do not raise. */
  sellerMoved?: boolean;
}): BuyerMove {
  if (input.userTimedOut) return { type: "walk", reason: "timeout" };
  if (detectScam(input.sellerText)) return { type: "walk", reason: "scam" };

  if (detectSeriousDefect(input.sellerText)) {
    if (input.askedTopics.includes("defect") || input.questionsAsked >= 2) {
      return { type: "walk", reason: "defect" };
    }
    return { type: "ask", topic: "defect", question: questionForTopic("defect") };
  }

  const trigger = detectQuestionTrigger(input.sellerText);
  if (
    trigger &&
    trigger !== "defect" &&
    input.questionsAsked < 2 &&
    !input.askedTopics.includes(trigger)
  ) {
    return { type: "ask", topic: trigger, question: questionForTopic(trigger) };
  }

  const cap = maxOfferCents(input.budgetCents);
  if (input.sellerAskCents === null) {
    const opening = openingOfferCents(input);
    if (opening === null) return { type: "walk", reason: "insulting" };
    return offerMove(opening, input, cap, "open");
  }

  if (input.sellerAskCents <= input.budgetCents && canAccept(input, cap)) {
    return { type: "accept", cents: input.sellerAskCents };
  }

  const lastRound = input.offersSent >= input.maxRounds - 1;
  const last = input.lastOfferCents ?? 0;
  let next = counterOfferCents(last, cap);
  // Raising by 1–2 € looks petty and wastes rounds: close to the top, go to the top at once.
  if (input.lastOfferCents !== null && next > last && next - last < MIN_STEP_CENTS) next = cap;
  const stuck = input.lastOfferCents !== null && next === input.lastOfferCents;
  const holds = input.holdsUsed ?? 0;
  const finalSent = (input.tacticsUsed ?? []).includes("final");

  if (lastRound || stuck) {
    if (input.sellerAskCents <= input.budgetCents && canStretch(input, cap)) {
      return { type: "accept", cents: input.sellerAskCents };
    }
    if (!stuck && next > last) return offerMove(next, input, cap, "counter");
    if (input.sellerAskCents <= input.budgetCents && input.risk === "high") {
      return { type: "walk", reason: "risk" };
    }
    // At its highest price: hold with other arguments, then one clear last offer – then leave.
    if (!finalSent && (holds >= HOLD_ROUNDS || input.offersSent >= input.maxRounds - 2)) {
      return offerMove(last, input, cap, "final");
    }
    if (!finalSent && !lastRound) return offerMove(last, input, cap, "hold");
    return { type: "walk", reason: "above-budget" };
  }

  // Never negotiate against yourself: if the seller did not move, hold and argue instead of raising.
  if (input.sellerMoved === false && input.lastOfferCents !== null && holds < HOLD_ROUNDS) {
    return offerMove(last, input, cap, "hold");
  }
  return offerMove(next, input, cap, "counter");
}

function offerMove(
  cents: number,
  input: {
    askingCents: number;
    marketCents: number;
    competitorCents: number | null;
    facts: string[];
    tacticsUsed?: Tactic[];
  },
  cap: number,
  phase: "open" | "counter" | "hold" | "final",
): BuyerMove {
  const capped = Math.min(cents, cap);
  const citeMarket = input.askingCents > input.marketCents ? input.marketCents : null;
  return {
    type: "offer",
    cents: capped,
    citeMarketCents: citeMarket,
    competitorCents: input.competitorCents,
    facts: input.facts,
    tactic: chooseTactic({
      phase,
      used: input.tacticsUsed ?? [],
      askingCents: input.askingCents,
      marketCents: input.marketCents,
      competitorCents: input.competitorCents,
      offerCents: capped,
    }),
  };
}

function canAccept(input: Parameters<typeof decideBuyerMove>[0], cap: number): boolean {
  const ask = input.sellerAskCents;
  if (ask === null || ask > input.budgetCents) return false;
  if (!canStretch(input, cap)) return false;
  const near = ask > cap;
  const lastRound = input.offersSent >= input.maxRounds - 1;
  if (near && input.offersSent < BIDS_BEFORE_NEAR_BUDGET && !lastRound) return false;
  if (lastRound) return true;
  const last = input.lastOfferCents;
  if (last !== null && ask <= last) return true;
  if (last !== null && !near && ask - last <= SMALL_GAP_CENTS) return true;
  if (last !== null && !near && ask - last <= Math.round(last * SMALL_GAP_RATIO)) return true;
  if (near && input.offersSent >= BIDS_BEFORE_NEAR_BUDGET) return true;
  return false;
}

/**
 * Risky listings and an explicit user price wish do not auto-stretch to the
 * full budget. Acceptance still cannot exceed the budget.
 */
function canStretch(input: Parameters<typeof decideBuyerMove>[0], cap: number): boolean {
  const ask = input.sellerAskCents;
  if (ask === null) return false;
  if (ask > input.budgetCents) return false;
  if (ask <= cap) return true;
  if (input.risk === "high") return false;
  if (input.targetCents !== null) {
    const room = Math.max(SMALL_GAP_CENTS, Math.round(input.targetCents * SMALL_GAP_RATIO));
    return ask <= input.targetCents + room;
  }
  return true;
}

export function absorbUserWish(text: string): { note: string; targetCents: number | null } {
  const amounts = [...text.matchAll(/(\d{2,5})(?:[.,]00)?\s*(?:€|euro)/gi)];
  const last = amounts.at(-1);
  const targetCents = last ? Number(last[1]) * 100 : null;
  return { note: text.trim(), targetCents };
}
