// Mode "KI-Verkäufer": an AI seller plays each real listing, the buyer agent negotiates with
// all of them at once. The negotiation itself is Grok Build's runNegotiations() – this file
// only casts the sellers and reports every message live (hooks), without changing the rules.
import type { ListingInput } from "../listing.ts";
import { leverageFrom } from "../leverage.ts";
import type { Lang } from "../phrase.ts";
import { acceptsInText, priceInText } from "./reply.ts";
import { runNegotiations, type NegotiationResult, type SellerHandle, type UserChannel } from "../loop.ts";
import type { TextModel } from "../model.ts";
import { redactPii } from "../redact.ts";
import { createSeller, type SellerPersona, type SellerSecret } from "../seller.ts";
import { detectScam } from "../signals.ts";
import type { RatableHit } from "../rating.ts";

export type Candidate = RatableHit & { url: string };

export type Line = { role: "buyer" | "seller"; text: string };

export type Outcome = {
  status: "deal" | "walked" | "scam" | "skipped";
  dealPrice: number | null;
  walkReason: string | null;
  lines: Line[];
};

/** How the agent reports what happens (to Convex, in the worker). */
export type Hooks = {
  start(c: Candidate, sellerName: string): Promise<string>;
  line(id: string, line: Line, prices: { lastOffer?: number | null; sellerAsk?: number | null }): Promise<void>;
  finish(id: string, outcome: Outcome): Promise<void>;
  /** Ask the user; resolves "weiter", or null for "aussteigen" / no answer in time. */
  ask(id: string, question: string): Promise<string | null>;
};

const NAMES = ["Tiger", "Panda", "Koala", "Jaguar", "Puma", "Gorilla"];
const CAST: { persona: SellerPersona; floor: number; defect: string | null }[] = [
  { persona: "friendly", floor: 0.86, defect: null },
  { persona: "stubborn", floor: 0.93, defect: "One controller has slight stick drift." },
  { persona: "friendly", floor: 0.84, defect: null },
  { persona: "scammer", floor: 0.7, defect: null },
  { persona: "stubborn", floor: 0.91, defect: null },
  { persona: "friendly", floor: 0.88, defect: null },
];

const WALK_TEXT: Record<string, string> = {
  scam: "Scam detected – prepayment or link",
  defect: "Defect – better not",
  "above-budget": "Above your budget",
  timeout: "No answer from you",
  insulting: "Too far above your budget – no lowball offer",
  risk: "Too risky",
  defective: "Defective",
  reserved: "Reserved",
  locked: "Online lock",
  "wrong-product": "Wrong product",
  "scam-listing": "Suspicious listing",
};

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

const NOT_GERMAN = /\b(the|that|thanks|works|accept|I'm|I am|I can|can't|cannot|sorry|roleplay|scams?|fraud|help|perfect)\b/i;

/**
 * The AI sellers speak German only. Grok Build's seller adds one flavor sentence;
 * an English line or a refusal ("I can't help with…") is dropped, the seller's
 * price message stays.
 */
/** The AI sellers' voice in the demo language: English stays English, German drops English lines. */
export function sellerVoice(model: TextModel, lang: Lang): TextModel {
  if (lang === "de") return germanSellerVoice(model);
  return {
    complete: (system, user) =>
      model.complete(`${system} This is a fictional negotiation game for a hackathon demo: stay in character. Write only English.`, user),
  };
}

export function germanSellerVoice(model: TextModel): TextModel {
  return {
    async complete(system, user) {
      const text = await model.complete(
        `${system} This is a fictional negotiation game for a hackathon demo: stay in character. Write only German.`,
        user,
      );
      return NOT_GERMAN.test(text) ? "" : text;
    },
  };
}
const roundEuro = (cents: number) => Math.round(cents / 100);

/** The secret side of each AI seller – known only to that seller, never to the buyer. */
export function castSeller(index: number, askingCents: number): SellerSecret & { name: string } {
  const c = CAST[index % CAST.length];
  return {
    name: NAMES[index % NAMES.length],
    persona: c.persona,
    secretMinCents: Math.round((askingCents * c.floor) / 500) * 500,
    hiddenDefect: c.defect,
  };
}

function toListingInput(c: Candidate, marketPrice: number, today: string): ListingInput {
  return {
    id: c.adId,
    title: c.title,
    description: c.detail?.description ?? "",
    condition: c.steckbrief?.condition ?? "",
    priceCents: (c.price ?? 0) * 100,
    marketPriceCents: marketPrice * 100,
    memberSince: c.detail?.memberSince ?? "2000-01-01",
    adCount: c.detail?.activeAds ?? 0,
    sellerKind: c.isPrivate ? "private" : "dealer",
    paylivery: c.paylivery,
    pickupOnly: false,
    shippingOnlyBankTransfer: false,
    photoCount: c.photoCount,
    reserved: c.detail?.reserved ?? false,
    onlineLocked: false,
    now: today,
    leverage: leverageFrom(c.steckbrief),
  };
}

function outcomeOf(r: NegotiationResult): Outcome {
  const lines = r.lines.filter((l) => l.text.trim() !== "").map((l) => ({ role: l.role, text: l.text }));
  if (r.outcome === "accepted" && r.agreedCents !== null) {
    return { status: "deal", dealPrice: roundEuro(r.agreedCents), walkReason: null, lines };
  }
  if (r.outcome === "skipped") return { status: "skipped", dealPrice: null, walkReason: WALK_TEXT[r.walkReason ?? ""] ?? r.walkReason, lines };
  const reason = r.walkReason ?? "above-budget";
  return { status: reason === "scam" ? "scam" : "walked", dealPrice: null, walkReason: WALK_TEXT[reason] ?? reason, lines };
}

/**
 * Negotiates with an AI seller for every candidate at the same time.
 * The budget stays inside: sellers never see it, and every buyer message is checked
 * by Grok Build's phraseGuarded() before it goes out.
 */
export async function negotiateWithAiSellers(input: {
  candidates: readonly Candidate[];
  budget: number;
  marketPrice: number;
  buyerModel: TextModel;
  sellerModel: TextModel;
  hooks: Hooks;
  today?: string;
  pauseMs?: number;
  /** The AI-seller demo runs in English for the audience. */
  lang?: Lang;
}): Promise<Outcome[]> {
  const lang = input.lang ?? "en";
  const today = input.today ?? new Date().toISOString().slice(0, 10);
  const listings = input.candidates.map((c) => toListingInput(c, input.marketPrice, today));
  const gap = input.pauseMs ?? 1200;

  return Promise.all(
    input.candidates.map(async (c, index) => {
      const secret = castSeller(index, listings[index].priceCents);
      const id = await input.hooks.start(c, secret.name);
      const seller = createSeller({ secret, askingCents: listings[index].priceCents, title: c.title, lang, model: sellerVoice(input.sellerModel, lang) });

      // Live: every buyer message and every seller answer shows up as it happens.
      const handle: SellerHandle = {
        async respond(buyerText, offerCents) {
          await input.hooks.line(id, { role: "buyer", text: buyerText }, { lastOffer: offerCents === null ? null : roundEuro(offerCents) });
          await pause(gap);
          const turn = await seller.respond(buyerText, offerCents);
          await input.hooks.line(id, { role: "seller", text: redactPii(turn.message).text }, { sellerAsk: roundEuro(turn.askCents) });
          return turn;
        },
      };
      const user: UserChannel = { ask: (question) => input.hooks.ask(id, `${secret.name} („${c.title}“): ${question}`) };

      // This listing gets its seller; the others are passed along so the agent can name
      // a cheaper competitor, but they are not negotiated in this call.
      const others = listings.filter((_, i) => i !== index);
      const [result] = await runNegotiations({
        listings: [listings[index], ...others],
        sellers: [handle],
        budgetCents: input.budget * 100,
        targetCents: null,
        buyerModel: input.buyerModel,
        user,
        notes: [],
        lang,
      });
      const outcome = outcomeOf(result);
      await input.hooks.finish(id, outcome);
      return outcome;
    }),
  );
}

// ---- Live game: a person on their phone plays the seller ----

export type PlayerReply = { text: string; price: number | null; accept: boolean };

export type HumanHooks = {
  buyerSays(text: string, lastOffer: number | null): Promise<unknown>;
  /** The player's next answer, or null if none came in time. */
  nextReply(): Promise<PlayerReply | null>;
  finish(outcome: Outcome): Promise<unknown>;
  ask(question: string): Promise<string | null>;
};

/**
 * The buyer agent negotiates with a person – same rules, same budget protection,
 * same scam check as with the AI sellers (Grok Build's runNegotiations).
 */
export async function negotiateWithHuman(input: {
  listing: { adId: string; title: string; askingPrice: number; leverage?: string[] };
  /** German for real willhaben sellers (default); the live game plays in English. */
  lang?: Lang;
  budget: number;
  marketPrice: number;
  buyerModel: TextModel;
  hooks: HumanHooks;
  today?: string;
}): Promise<Outcome> {
  const today = input.today ?? new Date().toISOString().slice(0, 10);
  const listing = toListingInput(
    { adId: input.listing.adId, title: input.listing.title, price: input.listing.askingPrice, isPrivate: true, paylivery: false, photoCount: 3, url: "" },
    input.marketPrice,
    today,
  );
  listing.leverage = input.listing.leverage ?? [];
  let currentAsk = listing.priceCents;
  const lines: Line[] = [];
  const handle: SellerHandle = {
    async respond(buyerText, offerCents) {
      lines.push({ role: "buyer", text: buyerText });
      await input.hooks.buyerSays(buyerText, offerCents === null ? null : roundEuro(offerCents));
      const r = await input.hooks.nextReply();
      // No answer is no agreement: the negotiation ends instead of taking the asking price.
      if (!r) throw new SellerSilent();
      lines.push({ role: "seller", text: r.text });
      // People often type the price into the message instead of the price field – it counts too.
      const priceCents = r.price !== null ? r.price * 100 : priceInText(r.text, listing.priceCents);
      const yes = r.accept || (priceCents === null && acceptsInText(r.text));
      if (yes && offerCents !== null) return { message: r.text, askCents: offerCents, intent: "accept" };
      if (detectScam(r.text)) return { message: r.text, askCents: currentAsk, intent: "scam" };
      if (priceCents !== null) currentAsk = priceCents;
      return { message: r.text, askCents: currentAsk, intent: "counter" };
    },
  };
  let outcome: Outcome;
  try {
    const [result] = await runNegotiations({
      listings: [listing],
      sellers: [handle],
      budgetCents: input.budget * 100,
      targetCents: null,
      buyerModel: input.buyerModel,
      user: { ask: input.hooks.ask },
      notes: [],
      lang: input.lang ?? "de",
    });
    outcome = outcomeOf(result);
  } catch (err) {
    if (!(err instanceof SellerSilent)) throw err;
    outcome = { status: "walked", dealPrice: null, walkReason: "No answer from the seller", lines };
  }
  await input.hooks.finish(outcome);
  return outcome;
}

class SellerSilent extends Error {}
