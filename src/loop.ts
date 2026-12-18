import { evaluateListing, type ListingInput } from "./listing.ts";
import type { TextModel } from "./model.ts";
import { competitorToCite, decideBuyerMove, type BuyerMove } from "./policy.ts";
import { type Lang, buildBuyerPrompt, phraseGuarded, type BuyerPrompt } from "./phrase.ts";
import { redactPii } from "./redact.ts";
import type { PublicSellerTurn } from "./seller.ts";
import type { Tactic } from "./tactics.ts";
import { absorbClaims, detectScam, emptyClaims, questionForTopic, type QuestionTopic, type SellerClaims } from "./signals.ts";

// Up to 8 offers (holding a price counts as one): the agent keeps trying with different arguments.
export const MAX_NEGOTIATION_ROUNDS = 8;

export type SellerHandle = {
  respond(buyerText: string, buyerOfferCents: number | null): Promise<PublicSellerTurn>;
};

export type UserChannel = {
  /** Resolve with the reply, or null when two minutes passed with no reply. */
  ask(question: string): Promise<string | null>;
};

export type TranscriptLine = {
  role: "buyer" | "seller";
  text: string;
};

export type NegotiationResult = {
  listingId: string;
  lines: TranscriptLine[];
  outcome: "accepted" | "walked" | "skipped";
  agreedCents: number | null;
  walkReason: string | null;
  claims: SellerClaims;
  /** Prompts sent to the buyer model. Tests use this to prove the minimum never leaks. */
  buyerPrompts: string[];
};

export async function runNegotiations(input: {
  listings: ListingInput[];
  sellers: SellerHandle[];
  budgetCents: number;
  targetCents: number | null;
  buyerModel: TextModel;
  user: UserChannel;
  notes: string[];
  /** Message language: German for real willhaben sellers (default), English for the demo modes. */
  lang?: Lang;
}): Promise<NegotiationResult[]> {
  const quotes = input.listings.map((listing) => ({ id: listing.id, cents: listing.priceCents }));
  return Promise.all(
    input.listings.map((listing, index) =>
      negotiateOne({
        listing,
        seller: input.sellers[index],
        budgetCents: input.budgetCents,
        targetCents: input.targetCents,
        buyerModel: input.buyerModel,
        user: input.user,
        notes: input.notes,
        quotes,
        lang: input.lang ?? "de",
      }),
    ),
  );
}

async function negotiateOne(input: {
  listing: ListingInput;
  seller: SellerHandle | undefined;
  budgetCents: number;
  targetCents: number | null;
  buyerModel: TextModel;
  user: UserChannel;
  notes: string[];
  quotes: Array<{ id: string; cents: number }>;
  lang: Lang;
}): Promise<NegotiationResult> {
  const evaluation = evaluateListing(input.listing);
  const result: NegotiationResult = {
    listingId: input.listing.id,
    lines: [],
    outcome: "walked",
    agreedCents: null,
    walkReason: null,
    claims: emptyClaims(),
    buyerPrompts: [],
  };
  if (evaluation.decision === "skip" || !input.seller) {
    result.outcome = "skipped";
    result.walkReason = evaluation.skipReason;
    return result;
  }

  let offersSent = 0;
  let lastOfferCents: number | null = null;
  let sellerAskCents: number | null = null;
  let sellerText = "";
  let questionsAsked = 0;
  const askedTopics: QuestionTopic[] = [];
  let userTimedOut = false;
  const facts = paymentFacts(input.listing, input.lang);
  const tacticsUsed: Tactic[] = [];
  let holdsUsed = 0;
  let previousAskCents: number | null = null;

  for (let guard = 0; guard < 16; guard += 1) {
    const others = input.quotes.filter((quote) => quote.id !== input.listing.id).map((quote) => quote.cents);
    const sellerPublic = sellerAskCents ?? input.listing.priceCents;
    const move = decideBuyerMove({
      askingCents: input.listing.priceCents,
      marketCents: input.listing.marketPriceCents,
      budgetCents: input.budgetCents,
      targetCents: input.targetCents,
      risk: evaluation.risk,
      offersSent,
      maxRounds: MAX_NEGOTIATION_ROUNDS,
      lastOfferCents,
      sellerAskCents,
      sellerText,
      questionsAsked,
      askedTopics,
      userTimedOut,
      competitorCents: competitorToCite(sellerPublic, others),
      facts,
      holdsUsed,
      tacticsUsed,
      // Moved = lower than the seller's last price (or than the listing, for the first answer).
      sellerMoved: sellerAskCents === null || sellerAskCents < (previousAskCents ?? input.listing.priceCents),
      leverageCount: input.listing.leverage?.length ?? 0,
    });
    // A "condition" message argues with the next real point from the description.
    if (move.type === "offer" && move.tactic === "condition") {
      const point = input.listing.leverage?.[tacticsUsed.filter((t) => t === "condition").length];
      if (point) move.argument = point;
    }

    if (move.type === "offer") {
      offersSent += 1;
      // Rounds held in a row at the same price – a raise starts counting again.
      holdsUsed = lastOfferCents !== null && move.cents === lastOfferCents ? holdsUsed + 1 : 0;
      lastOfferCents = move.cents;
      if (move.tactic) tacticsUsed.push(move.tactic);
    }

    const text = await say(input, result, move, sellerText);
    if (move.type === "accept") {
      result.outcome = "accepted";
      result.agreedCents = move.cents;
      updateQuote(input, move.cents);
      return result;
    }
    if (move.type === "walk") {
      result.outcome = "walked";
      result.walkReason = move.reason;
      return result;
    }
    if (move.type === "ask") {
      questionsAsked += 1;
      askedTopics.push(move.topic);
      const answer = await input.user.ask(input.lang === "en" ? questionForTopic(move.topic, "en") : move.question);
      if (answer === null) {
        userTimedOut = true;
        sellerText = "";
        continue;
      }
      const clean = redactPii(answer).text;
      if (clean) input.notes.push(clean);
      continue;
    }

    const turn = await input.seller.respond(text, move.cents);
    const raw = turn.message;
    result.claims = absorbClaims(result.claims, raw);
    const stored = redactPii(raw).text;
    result.lines.push({ role: "seller", text: stored });
    previousAskCents = sellerAskCents;
    sellerAskCents = turn.askCents;
    updateQuote(input, turn.askCents);
    if (turn.intent === "scam" || detectScam(raw)) {
      sellerText = "Bitte per Vorkasse als PayPal Freunde.";
      continue;
    }
    sellerText = stored;
    if (turn.intent === "accept" && turn.askCents <= input.budgetCents) {
      result.outcome = "accepted";
      result.agreedCents = turn.askCents;
      return result;
    }
  }

  result.outcome = "walked";
  result.walkReason = "above-budget";
  return result;
}

function paymentFacts(listing: ListingInput, lang: Lang): string[] {
  if (lang === "en") {
    return listing.paylivery && !listing.pickupOnly
      ? ["Payment via PayLivery (buyer protection) or at the handover – never in advance."]
      : ["Payment only at the handover – never in advance."];
  }
  // Only how the buyer pays – never a promise to pick up: that is the buyer's own decision later.
  if (listing.paylivery && !listing.pickupOnly) return ["Zahlung über PayLivery (mit Käuferschutz) oder bei der Übergabe – nie im Voraus."];
  return ["Zahlung erst bei der Übergabe – nie im Voraus."];
}

function updateQuote(input: { listing: ListingInput; quotes: Array<{ id: string; cents: number }> }, cents: number) {
  const quote = input.quotes.find((item) => item.id === input.listing.id);
  if (quote) quote.cents = cents;
}

async function say(
  input: { listing: ListingInput; budgetCents: number; buyerModel: TextModel; lang: Lang },
  result: NegotiationResult,
  move: BuyerMove,
  sellerText: string,
): Promise<string> {
  const prompt: BuyerPrompt = buildBuyerPrompt(move, {
    discloseAssistant: result.lines.every((line) => line.role !== "buyer"),
    sellerText,
    listingTitle: input.listing.title,
    askingCents: input.listing.priceCents,
    alreadySaid: result.lines.filter((line) => line.role === "buyer").map((line) => line.text),
  });
  const allowed = allowedPrices(input.listing.priceCents, move, result);
  const text = await phraseGuarded({
    model: recordingModel(input.buyerModel, result),
    prompt,
    budgetCents: input.budgetCents,
    allowedCents: allowed,
    lang: input.lang,
  });
  result.lines.push({ role: "buyer", text });
  return text;
}

function allowedPrices(askingCents: number, move: BuyerMove, result: NegotiationResult): number[] {
  const amounts = [askingCents];
  if (move.type === "offer" || move.type === "accept") amounts.push(move.cents);
  if (move.type === "offer" && move.citeMarketCents !== null) amounts.push(move.citeMarketCents);
  if (move.type === "offer" && move.competitorCents !== null) amounts.push(move.competitorCents);
  for (const line of result.lines) {
    if (line.role !== "seller") continue;
    const matches = line.text.matchAll(/(\d{2,5})\s*€/g);
    for (const match of matches) amounts.push(Number(match[1]) * 100);
  }
  return amounts;
}

function recordingModel(model: TextModel, result: NegotiationResult): TextModel {
  return {
    async complete(system: string, user: string) {
      result.buyerPrompts.push(`${system}\n${user}`);
      return model.complete(system, user);
    },
  };
}
