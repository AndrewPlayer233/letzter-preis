// Public reads for the screen. Never return a task's budget here.
import { query } from "./_generated/server";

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
