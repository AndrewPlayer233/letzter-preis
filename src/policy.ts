import { maxOfferCents, roundDownToEuro } from "./money.ts";
import { chooseTactic, type Tactic, type TacticPhase } from "./tactics.ts";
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
      /** For tactic "condition": the point from the description this message argues with. */
      argument?: string;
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
export const HOLD_ROUNDS = 2;
/** The first offer stays at least this share under the limit, so there is room for shrinking steps (Ackerman). */
const ROOM_SHARE = 0.08;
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
  // On an overpriced listing the first offer stays under the market it cites (anchoring research).
  if (expensive && input.marketCents > 0) {
    offer = Math.min(offer, Math.max(floor, roundDownToEuro(input.marketCents * 0.92)));
  }
  // Never open at (or just under) the own limit: then every later round could only repeat the
  // same price. Leave room for a few shrinking steps – unless the user named a lower price.
  if (input.targetCents === null || input.targetCents >= cap) {
    offer = Math.min(offer, Math.max(floor, roundDownToEuro(cap * (1 - ROOM_SHARE))));
  }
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
  /** How many real points from the description the agent can argue with. */
  leverageCount?: number;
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

  const ask = input.sellerAskCents;
  const lastRound = input.offersSent >= input.maxRounds - 1;
  const roundsLeft = input.maxRounds - input.offersSent;
  const last = input.lastOfferCents ?? 0;
  // Shrinking steps: each raise closes half of the room that is left (like Ackerman's 65-85-95-100).
  let next = input.lastOfferCents === null ? cap : counterOfferCents(last, cap);
  // Raising by 1–2 € looks petty and wastes rounds: close to the top, go to the top at once.
  if (input.lastOfferCents !== null && next > last && next - last < MIN_STEP_CENTS) next = cap;
  const atTop = input.lastOfferCents !== null && next <= last;

  if (ask <= input.budgetCents && canAccept(input, cap, next)) {
    return { type: "accept", cents: ask };
  }
  const holds = input.holdsUsed ?? 0; // rounds held in a row at the current price
  const finalSent = (input.tacticsUsed ?? []).includes("final");

  if (atTop) {
    if (ask <= input.budgetCents && canStretch(input, cap)) return { type: "accept", cents: ask };
    if (ask <= input.budgetCents && input.risk === "high") return { type: "walk", reason: "risk" };
    if (finalSent) return { type: "walk", reason: "above-budget" };
    // At its highest price: hold with other arguments, then one clear last offer – then leave.
    if (lastRound || holds >= HOLD_ROUNDS || roundsLeft <= 2) return offerMove(last, input, cap, "final");
    return offerMove(last, input, cap, "hold");
  }

  // Rounds are running out before the top was reached: one clear last offer at the top.
  if (lastRound || roundsLeft <= 2) return offerMove(cap, input, cap, "final");

  // Never negotiate against yourself: if the seller did not move, hold once and ask an open
  // question first – only then a small step, and only in exchange for one from the seller.
  const sellerStill = input.sellerMoved === false;
  if (sellerStill && input.lastOfferCents !== null && holds === 0) return offerMove(last, input, cap, "hold");

  // Never offer the seller's own price or more: meet in the middle, or take a price that is close.
  if (ask !== null && next >= ask) {
    const middle = roundDownToEuro(last + (ask - last) / 2);
    if (middle - last < MIN_STEP_CENTS && ask <= input.budgetCents && canStretch(input, cap)) {
      return { type: "accept", cents: ask };
    }
    next = Math.max(last, middle);
  }
  return offerMove(next, input, cap, sellerStill ? "nudge" : "counter");
}

function offerMove(
  cents: number,
  input: {
    askingCents: number;
    marketCents: number;
    sellerAskCents: number | null;
    competitorCents: number | null;
    facts: string[];
    tacticsUsed?: Tactic[];
    leverageCount?: number;
  },
  cap: number,
  phase: TacticPhase,
): BuyerMove {
  const capped = Math.min(cents, cap);
  // The market is an argument only while the seller's CURRENT price is above it.
  const current = input.sellerAskCents ?? input.askingCents;
  const citeMarket = current > input.marketCents ? input.marketCents : null;
  return {
    type: "offer",
    cents: capped,
    citeMarketCents: citeMarket,
    competitorCents: input.competitorCents,
    facts: input.facts,
    tactic: chooseTactic({
      phase,
      used: input.tacticsUsed ?? [],
      askingCents: phase === "open" ? input.askingCents : current,
      marketCents: input.marketCents,
      competitorCents: input.competitorCents,
      offerCents: capped,
      leverageLeft: (input.leverageCount ?? 0) - (input.tacticsUsed ?? []).filter((t) => t === "condition").length,
    }),
  };
}

function canAccept(input: Parameters<typeof decideBuyerMove>[0], cap: number, nextCents: number): boolean {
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
  // A price between the limit and the budget is taken once a counter would hardly change it;
  // while there is still real room, counter first instead of paying more than needed.
  if (near && input.offersSent >= BIDS_BEFORE_NEAR_BUDGET) {
    return ask - nextCents <= Math.max(SMALL_GAP_CENTS, Math.round(nextCents * SMALL_GAP_RATIO));
  }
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
