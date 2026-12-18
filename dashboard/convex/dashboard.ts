// Public reads for the screen. Never return a task's budget here.
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

export const current = query({
  args: {},
  handler: async (ctx) => {
    const task = await ctx.db.query("tasks").order("desc").first();
    if (!task) return null;
    return { _id: task._id, product: task.product, status: task.status, phase: task.phase };
  },
});

export const listings = query({
  args: {},
  handler: async (ctx) => {
    const task = await ctx.db.query("tasks").order("desc").first();
    if (!task) return [];
    return await ctx.db.query("listings").withIndex("by_task", (q) => q.eq("taskId", task._id)).collect();
  },
});

export const frame = query({
  args: {},
  handler: async (ctx) => {
    const f = await ctx.db.query("frames").first();
    return f ? { image: f.image, caption: f.caption, at: f._creationTime } : null;
  },
});

export const chromeSize = query({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db.query("chromeSize").first();
    return row ? { width: row.width, height: row.height } : null;
  },
});

/** The dashboard reports how big the Chrome panel is (only the window in focus does). */
export const setChromeSize = mutation({
  args: { width: v.number(), height: v.number() },
  handler: async (ctx, args) => {
    const width = Math.round(Math.min(4000, Math.max(80, args.width)));
    const height = Math.round(Math.min(4000, Math.max(80, args.height)));
    const row = await ctx.db.query("chromeSize").first();
    if (!row) return void (await ctx.db.insert("chromeSize", { width, height }));
    if (Math.abs(row.width - width) < 4 && Math.abs(row.height - height) < 4) return;
    await ctx.db.patch(row._id, { width, height });
  },
});

export const negotiations = query({
  args: {},
  handler: async (ctx) => {
    const task = await ctx.db.query("tasks").order("desc").first();
    if (!task) return [];
    return await ctx.db.query("negotiations").withIndex("by_task", (q) => q.eq("taskId", task._id)).collect();
  },
});

/** Your answer to the agent's question (once only). */
export const answerQuestion = mutation({
  args: { questionId: v.id("questions"), answer: v.union(v.literal("weiter"), v.literal("aussteigen")) },
  handler: async (ctx, { questionId, answer }) => {
    const q = await ctx.db.get(questionId);
    if (!q || q.answer !== null) return;
    await ctx.db.patch(questionId, { answer });
  },
});

export const settings = query({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db.query("settings").first();
    return { mode: row?.mode ?? "ai", realConfirmed: row?.realConfirmed ?? false };
  },
});

export const setMode = mutation({
  args: { mode: v.union(v.literal("ai"), v.literal("game"), v.literal("real")), confirmReal: v.optional(v.boolean()) },
  handler: async (ctx, { mode, confirmReal }) => {
    const row = await ctx.db.query("settings").first();
    // The real mode needs a fresh "yes, I really want to buy" every time it is switched on.
    const stayingReal = mode === "real" && row?.mode === "real" && row.realConfirmed;
    const realConfirmed = mode === "real" ? stayingReal || confirmReal === true : false;
    if (mode === "real" && !realConfirmed) return { ok: false as const };
    if (row) await ctx.db.patch(row._id, { mode, realConfirmed });
    else await ctx.db.insert("settings", { mode, realConfirmed });
    return { ok: true as const };
  },
});
