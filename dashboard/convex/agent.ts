// Functions for the local agent process. Every call carries AGENT_SECRET,
// because only the agent may read a task's budget or write results.
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { taskStatus } from "./schema";

function checkSecret(secret: string) {
  const expected = process.env.AGENT_SECRET;
  if (!expected || secret !== expected) throw new Error("forbidden");
}

export const nextTask = query({
  args: { secret: v.string() },
  handler: async (ctx, { secret }) => {
    checkSecret(secret);
    return await ctx.db
      .query("tasks")
      .withIndex("by_status", (q) => q.eq("status", "queued"))
      .order("asc")
      .first();
  },
});

export const update = mutation({
  args: {
    secret: v.string(),
    taskId: v.id("tasks"),
    status: v.optional(taskStatus),
    phase: v.optional(v.string()),
  },
  handler: async (ctx, { secret, taskId, status, phase }) => {
    checkSecret(secret);
    const patch: { status?: typeof status; phase?: string } = {};
    if (status) patch.status = status;
    if (phase !== undefined) patch.phase = phase;
    await ctx.db.patch(taskId, patch);
  },
});

const hit = v.object({
  adId: v.string(),
  title: v.string(),
  price: v.union(v.number(), v.null()),
  location: v.string(),
  postcode: v.union(v.string(), v.null()),
  lat: v.union(v.number(), v.null()),
  lng: v.union(v.number(), v.null()),
  url: v.string(),
  imageUrl: v.union(v.string(), v.null()),
  isPrivate: v.boolean(),
  publishedAt: v.union(v.string(), v.null()),
  paylivery: v.optional(v.boolean()),
  photoCount: v.optional(v.number()),
  safety: v.optional(v.number()),
  safetyLabel: v.optional(v.union(v.literal("sicher"), v.literal("okay"), v.literal("riskant"))),
  reasons: v.optional(v.array(v.string())),
  skip: v.optional(v.union(v.string(), v.null())),
});

export const saveListings = mutation({
  args: { secret: v.string(), taskId: v.id("tasks"), hits: v.array(hit) },
  handler: async (ctx, { secret, taskId, hits }) => {
    checkSecret(secret);
    const old = await ctx.db.query("listings").withIndex("by_task", (q) => q.eq("taskId", taskId)).collect();
    for (const row of old) await ctx.db.delete(row._id);
    for (const { postcode: _postcode, ...h } of hits) await ctx.db.insert("listings", { taskId, ...h });
  },
});

export const frame = mutation({
  args: { secret: v.string(), image: v.string(), url: v.string(), caption: v.string() },
  handler: async (ctx, { secret, image, url, caption }) => {
    checkSecret(secret);
    const current = await ctx.db.query("frames").first();
    if (current) await ctx.db.patch(current._id, { image, url, caption });
    else await ctx.db.insert("frames", { image, url, caption });
  },
});

export const say = mutation({
  args: { secret: v.string(), text: v.string() },
  handler: async (ctx, { secret, text }) => {
    checkSecret(secret);
    await ctx.db.insert("messages", { role: "assistant", text });
  },
});
