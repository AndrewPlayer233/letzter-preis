// Public reads for the screen. Never return a task's budget here.
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { isPresenterKey, requirePresenter, requirePresenterInRealMode } from "./presenter";
import { clearAll } from "./reset";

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
  args: { width: v.number(), height: v.number(), key: v.string() },
  handler: async (ctx, args) => {
    requirePresenter(args.key); // only the presenter's screen shapes the agent's browser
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
    const rows = await ctx.db.query("negotiations").withIndex("by_task", (q) => q.eq("taskId", task._id)).collect();
    // The screen never shows a player's floor, role hint or phone token.
    return rows.map(({ playerToken: _t, secretMin: _m, persona: _p, pendingReply: _r, conversationUrl: _c, deviceId: _d, ...visible }) => visible);
  },
});

/** Your answer to the agent's question (once only). */
export const answerQuestion = mutation({
  args: { questionId: v.id("questions"), answer: v.union(v.literal("weiter"), v.literal("aussteigen")), key: v.string() },
  handler: async (ctx, { questionId, answer, key }) => {
    await requirePresenterInRealMode(ctx, key);
    const q = await ctx.db.get(questionId);
    if (!q || q.answer !== null) return;
    await ctx.db.patch(questionId, { answer });
  },
});

export const settings = query({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db.query("settings").first();
    return {
      mode: row?.mode ?? "ai",
      realConfirmed: row?.realConfirmed ?? false,
      realStopped: row?.realStopped ?? false,
      login: row?.login ?? "unknown",
    };
  },
});

export const setMode = mutation({
  args: {
    mode: v.union(v.literal("ai"), v.literal("game"), v.literal("real")),
    confirmReal: v.optional(v.boolean()),
    key: v.string(),
  },
  handler: async (ctx, { mode, confirmReal, key }) => {
    const row = await ctx.db.query("settings").first();
    // Anyone may switch between the demo modes; entering or leaving real mode needs the presenter key.
    if (mode === "real" || row?.mode === "real") requirePresenter(key);
    // The real mode needs a fresh "yes, I really want to buy" every time it is switched on.
    const stayingReal = mode === "real" && row?.mode === "real" && row.realConfirmed;
    const realConfirmed = mode === "real" ? stayingReal || confirmReal === true : false;
    if (mode === "real" && !realConfirmed) return { ok: false as const };
    const changed = (row?.mode ?? "ai") !== mode;
    // A fresh "yes" to the real mode also lifts an earlier "Stop".
    const fresh = mode === "real" && confirmReal === true ? { realStopped: false } : {};
    if (row) await ctx.db.patch(row._id, { mode, realConfirmed, ...fresh });
    else await ctx.db.insert("settings", { mode, realConfirmed, ...fresh });
    if (changed) {
      // Another mode is another game: start from scratch, then say what this mode does.
      await clearAll(ctx);
      await ctx.db.insert("messages", { role: "assistant", text: WELCOME[mode] });
    }
    return { ok: true as const };
  },
});

const WELCOME: Record<"ai" | "game" | "real", string> = {
  ai: "AI seller mode: Tell me what you're looking for. I search willhaben, check the listings – and AI sellers play the real sellers I negotiate with.",
  game: "Live game mode: Tell me what you're looking for. Then everyone in the room can become a seller via QR code and negotiate against me – whoever gets the best deal out of me wins.",
  real: "Real mode – only use this feature if you really want to buy something!!! I write to real sellers directly from your willhaben account and negotiate on my own until there's a deal. “Stop” at the top halts me immediately.",
};

/** Is this the presenter's key? (Decides only what the page shows; the server checks every call itself.) */
export const presenterOk = query({
  args: { key: v.string() },
  handler: async (_ctx, { key }) => isPresenterKey(key),
});

/** The presenter releases ONE drafted message to a real seller (real mode only). */
export const approveSend = mutation({
  args: { negotiationId: v.id("negotiations"), key: v.string() },
  handler: async (ctx, { negotiationId, key }) => {
    requirePresenter(key);
    const settings = await ctx.db.query("settings").first();
    if (settings?.mode !== "real" || !settings.realConfirmed) throw new Error("Only in confirmed real mode.");
    const n = await ctx.db.get(negotiationId);
    if (!n || n.kind !== "real" || n.status !== "draft" || !n.pendingText) return;
    await ctx.db.patch(negotiationId, { status: "approved" });
  },
});

export const discardDraft = mutation({
  args: { negotiationId: v.id("negotiations"), key: v.string() },
  handler: async (ctx, { negotiationId, key }) => {
    requirePresenter(key);
    const n = await ctx.db.get(negotiationId);
    if (!n || n.kind !== "real" || n.status !== "draft") return;
    await ctx.db.patch(negotiationId, { status: "discarded", pendingText: null, walkReason: "Discarded by you – the agent won't write here anymore." });
  },
});

/** "Stop" in real mode: no further message goes out (and "Continue" lifts it again). */
export const stopReal = mutation({
  args: { stopped: v.boolean(), key: v.string() },
  handler: async (ctx, { stopped, key }) => {
    requirePresenter(key);
    const row = await ctx.db.query("settings").first();
    if (row) await ctx.db.patch(row._id, { realStopped: stopped });
  },
});

/** Opens a Chrome window on the agent's PC at the willhaben login – you log in there yourself. */
export const requestLogin = mutation({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    requirePresenter(key);
    const row = await ctx.db.query("settings").first();
    if (row) await ctx.db.patch(row._id, { login: "requested" });
    else await ctx.db.insert("settings", { mode: "ai", realConfirmed: false, login: "requested" });
  },
});
