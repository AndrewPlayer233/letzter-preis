import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const taskStatus = v.union(
  v.literal("queued"),
  v.literal("running"),
  v.literal("done"),
  v.literal("failed"),
);

export default defineSchema({
  messages: defineTable({
    role: v.union(v.literal("user"), v.literal("assistant")),
    text: v.string(),
    pending: v.optional(v.boolean()),
  }),

  // A buying job from the chat. The budget is secret: only the agent (with its secret) reads it.
  tasks: defineTable({
    product: v.string(),
    query: v.string(),
    budget: v.optional(v.number()),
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
  }).index("by_task", ["taskId"]),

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
