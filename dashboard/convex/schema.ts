import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const taskStatus = v.union(
  v.literal("queued"),
  v.literal("running"),
  v.literal("done"),
  v.literal("failed"),
);

// Grok's reading of one listing: only facts from the text.
export const steckbrief = v.object({
  variant: v.string(),
  condition: v.string(),
  flaws: v.array(v.string()),
  included: v.array(v.string()),
  receipt: v.union(v.literal("ja"), v.literal("nein"), v.literal("unklar")),
  questions: v.array(v.string()),
  verdict: v.union(v.literal("ok"), v.literal("reject")),
  rejectReason: v.union(v.string(), v.null()),
  wishesMet: v.optional(v.array(v.string())),
});

export const checkState = v.union(v.literal("pending"), v.literal("done"), v.literal("failed"));

export const negotiationStatus = v.union(
  v.literal("waiting"),
  v.literal("running"),
  v.literal("deal"),
  v.literal("walked"),
  v.literal("scam"),
  v.literal("skipped"),
  // Real mode: a message to a real seller waits for the presenter's click on "Senden".
  v.literal("draft"),
  v.literal("approved"),
  v.literal("sent"),
  v.literal("failed"),
  v.literal("discarded"),
);

export default defineSchema({
  messages: defineTable({
    role: v.union(v.literal("user"), v.literal("assistant")),
    text: v.string(),
    pending: v.optional(v.boolean()),
    questionId: v.optional(v.id("questions")),
  }),

  // A buying job from the chat. The budget is secret: only the agent (with its secret) reads it.
  tasks: defineTable({
    product: v.string(),
    query: v.string(),
    budget: v.optional(v.number()),
    // Nice to have, not a must (e.g. "Controller dabei") – never part of the search words.
    wishes: v.optional(v.array(v.string())),
    status: taskStatus,
    phase: v.string(),
  }).index("by_status", ["status"]),

  listings: defineTable({
    taskId: v.id("tasks"),
    adId: v.string(),
    title: v.string(),
    price: v.union(v.number(), v.null()),
    location: v.string(),
    lat: v.union(v.number(), v.null()),
    lng: v.union(v.number(), v.null()),
    url: v.string(),
    imageUrl: v.union(v.string(), v.null()),
    isPrivate: v.boolean(),
    publishedAt: v.union(v.string(), v.null()),
    paylivery: v.optional(v.boolean()),
    photoCount: v.optional(v.number()),
    // Safety from the search data: 0–100, a label, the reasons, and why it is sorted out (if it is).
    safety: v.optional(v.number()),
    safetyLabel: v.optional(v.union(v.literal("sicher"), v.literal("okay"), v.literal("riskant"))),
    reasons: v.optional(v.array(v.string())),
    skip: v.optional(v.union(v.string(), v.null())),
    // From reading the listing page (never names or contact data).
    memberSince: v.optional(v.union(v.string(), v.null())),
    activeAds: v.optional(v.union(v.number(), v.null())),
    checked: v.optional(checkState),
    steckbrief: v.optional(steckbrief),
  }).index("by_task", ["taskId"]),

  // One negotiation between the buyer agent and a seller (an AI seller playing a real listing).
  negotiations: defineTable({
    taskId: v.id("tasks"),
    adId: v.string(),
    title: v.string(),
    sellerName: v.string(),
    status: negotiationStatus,
    askingPrice: v.union(v.number(), v.null()),
    lastOffer: v.union(v.number(), v.null()),
    sellerAsk: v.union(v.number(), v.null()),
    dealPrice: v.union(v.number(), v.null()),
    walkReason: v.union(v.string(), v.null()),
    lines: v.array(v.object({ role: v.union(v.literal("buyer"), v.literal("seller")), text: v.string() })),
    // Live game: a person plays the seller on their phone.
    kind: v.optional(v.union(v.literal("ai"), v.literal("human"), v.literal("real"))),
    url: v.optional(v.string()),
    // Real mode: the next message waits here for the presenter's "Senden"; where the chat lives.
    pendingText: v.optional(v.union(v.string(), v.null())),
    conversationUrl: v.optional(v.union(v.string(), v.null())),
    playerToken: v.optional(v.string()), // only the player's phone knows it
    deviceId: v.optional(v.string()), // one game per phone and round
    secretMin: v.optional(v.number()), // the player's floor – never shown to the agent or the screen
    persona: v.optional(v.string()),
    imageUrl: v.optional(v.union(v.string(), v.null())),
    location: v.optional(v.string()),
    awaiting: v.optional(v.union(v.literal("buyer"), v.literal("seller"))),
    pendingReply: v.optional(
      v.union(v.null(), v.object({ text: v.string(), price: v.union(v.number(), v.null()), accept: v.boolean() })),
    ),
  }).index("by_task", ["taskId"]),

  // The listings people can play in the live game (one role card per listing).
  roles: defineTable({
    taskId: v.id("tasks"),
    adId: v.string(),
    title: v.string(),
    imageUrl: v.union(v.string(), v.null()),
    askingPrice: v.number(),
    location: v.string(),
    market: v.number(),
    // Real points from the listing's description the buyer may argue with (flaws, no receipt).
    leverage: v.optional(v.array(v.string())),
  }).index("by_task", ["taskId"]),

  // A question the agent asks you during a negotiation (e.g. a defect the seller mentioned).
  questions: defineTable({
    negotiationId: v.id("negotiations"),
    text: v.string(),
    answer: v.union(v.literal("weiter"), v.literal("aussteigen"), v.null()),
  }),

  // Which mode the dashboard runs in: AI sellers, the QR game, or real listings.
  settings: defineTable({
    mode: v.union(v.literal("ai"), v.literal("game"), v.literal("real")),
    realConfirmed: v.boolean(),
    // Real mode sends by itself; "Stopp" halts every further message at once.
    realStopped: v.optional(v.boolean()),
    // willhaben login of the agent's Chrome (you log in yourself in a Chrome window on the PC).
    login: v.optional(
      v.union(v.literal("unknown"), v.literal("no"), v.literal("requested"), v.literal("open"), v.literal("ok"), v.literal("failed")),
    ),
  }),

  // Size of the Chrome panel on screen; the agent shapes its browser window to match.
  chromeSize: defineTable({
    width: v.number(),
    height: v.number(),
  }),

  // The latest picture of the agent's own Chrome window (one row, overwritten).
  frames: defineTable({
    image: v.string(),
    url: v.string(),
    caption: v.string(),
  }),
});
