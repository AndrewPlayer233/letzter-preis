// Functions for the local agent process. Every call carries AGENT_SECRET,
// because only the agent may read a task's budget or write results.
import { v } from "convex/values";
import { action, mutation, query } from "./_generated/server";
import { askGrok } from "./grok";
import { checkState, negotiationStatus, steckbrief, taskStatus } from "./schema";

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
    if (!(await ctx.db.get(taskId))) return; // the dashboard was emptied meanwhile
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
  args: { secret: v.string(), text: v.string(), taskId: v.optional(v.id("tasks")) },
  handler: async (ctx, { secret, text, taskId }) => {
    checkSecret(secret);
    // A job that was cleared away (new start, other mode) stays silent.
    if (taskId && !(await ctx.db.get(taskId))) return;
    await ctx.db.insert("messages", { role: "assistant", text });
  },
});

/** Does the job still exist? (The dashboard can be emptied at any time.) */
export const alive = query({
  args: { secret: v.string(), taskId: v.id("tasks") },
  handler: async (ctx, { secret, taskId }) => {
    checkSecret(secret);
    return (await ctx.db.get(taskId)) !== null;
  },
});

/**
 * Grok for the local agent. The xAI key stays in the Convex environment – the
 * laptop never holds it. Only the agent (with its secret) may call this.
 */
export const grok = action({
  args: {
    secret: v.string(),
    system: v.string(),
    user: v.string(),
    schemaName: v.optional(v.string()),
    schema: v.optional(v.any()),
    temperature: v.optional(v.number()),
  },
  handler: async (_ctx, { secret, system, user, schemaName, schema, temperature }) => {
    checkSecret(secret);
    return await askGrok(
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      schema ? { name: schemaName ?? "reply", schema } : undefined,
      temperature ?? 0.6,
    );
  },
});

const listingPatch = v.object({
  adId: v.string(),
  safety: v.optional(v.number()),
  safetyLabel: v.optional(v.union(v.literal("sicher"), v.literal("okay"), v.literal("riskant"))),
  reasons: v.optional(v.array(v.string())),
  skip: v.optional(v.union(v.string(), v.null())),
  memberSince: v.optional(v.union(v.string(), v.null())),
  activeAds: v.optional(v.union(v.number(), v.null())),
  paylivery: v.optional(v.boolean()),
  photoCount: v.optional(v.number()),
  checked: v.optional(checkState),
  steckbrief: v.optional(steckbrief),
});

/** Live updates while the agent reads the listings one by one. */
export const patchListings = mutation({
  args: { secret: v.string(), taskId: v.id("tasks"), patches: v.array(listingPatch) },
  handler: async (ctx, { secret, taskId, patches }) => {
    checkSecret(secret);
    const rows = await ctx.db.query("listings").withIndex("by_task", (q) => q.eq("taskId", taskId)).collect();
    const byAd = new Map(rows.map((r) => [r.adId, r]));
    for (const { adId, ...fields } of patches) {
      const row = byAd.get(adId);
      if (row) await ctx.db.patch(row._id, fields);
    }
  },
});

const status = negotiationStatus;
const line = v.object({ role: v.union(v.literal("buyer"), v.literal("seller")), text: v.string() });

export const startNegotiation = mutation({
  args: {
    secret: v.string(),
    taskId: v.id("tasks"),
    adId: v.string(),
    title: v.string(),
    sellerName: v.string(),
    askingPrice: v.union(v.number(), v.null()),
  },
  handler: async (ctx, { secret, ...fields }) => {
    checkSecret(secret);
    if (!(await ctx.db.get(fields.taskId))) return null;
    return await ctx.db.insert("negotiations", {
      ...fields,
      status: "running",
      lastOffer: null,
      sellerAsk: fields.askingPrice,
      dealPrice: null,
      walkReason: null,
      lines: [],
    });
  },
});

/** One more message in a negotiation (live). */
export const addLine = mutation({
  args: {
    secret: v.string(),
    negotiationId: v.id("negotiations"),
    line,
    lastOffer: v.optional(v.union(v.number(), v.null())),
    sellerAsk: v.optional(v.union(v.number(), v.null())),
    awaiting: v.optional(v.union(v.literal("buyer"), v.literal("seller"))),
  },
  handler: async (ctx, { secret, negotiationId, line: l, lastOffer, sellerAsk, awaiting }) => {
    checkSecret(secret);
    const n = await ctx.db.get(negotiationId);
    if (!n) return;
    await ctx.db.patch(negotiationId, {
      lines: [...n.lines, l],
      ...(awaiting ? { awaiting } : {}),
      ...(lastOffer !== undefined && lastOffer !== null ? { lastOffer } : {}),
      ...(sellerAsk !== undefined && sellerAsk !== null ? { sellerAsk } : {}),
    });
  },
});

export const finishNegotiation = mutation({
  args: {
    secret: v.string(),
    negotiationId: v.id("negotiations"),
    status,
    dealPrice: v.union(v.number(), v.null()),
    walkReason: v.union(v.string(), v.null()),
    lines: v.array(line),
  },
  handler: async (ctx, { secret, negotiationId, ...fields }) => {
    checkSecret(secret);
    if (!(await ctx.db.get(negotiationId))) return;
    await ctx.db.patch(negotiationId, fields);
  },
});

/** The agent asks you something; it shows in the chat with two buttons. */
export const ask = mutation({
  args: { secret: v.string(), negotiationId: v.id("negotiations"), text: v.string() },
  handler: async (ctx, { secret, negotiationId, text }) => {
    checkSecret(secret);
    if (!(await ctx.db.get(negotiationId))) return null;
    const id = await ctx.db.insert("questions", { negotiationId, text, answer: null });
    await ctx.db.insert("messages", { role: "assistant", text, questionId: id });
    return id;
  },
});

export const answerOf = query({
  args: { secret: v.string(), questionId: v.id("questions") },
  handler: async (ctx, { secret, questionId }) => {
    checkSecret(secret);
    return (await ctx.db.get(questionId))?.answer ?? null;
  },
});

export const mode = query({
  args: { secret: v.string() },
  handler: async (ctx, { secret }) => {
    checkSecret(secret);
    const row = await ctx.db.query("settings").first();
    return row?.mode ?? "ai";
  },
});

// ---- Live game (people play the sellers on their phones) ----

const role = v.object({
  adId: v.string(),
  title: v.string(),
  imageUrl: v.union(v.string(), v.null()),
  askingPrice: v.number(),
  location: v.string(),
  market: v.number(),
  leverage: v.optional(v.array(v.string())),
});

export const createRoles = mutation({
  args: { secret: v.string(), taskId: v.id("tasks"), roles: v.array(role) },
  handler: async (ctx, { secret, taskId, roles }) => {
    checkSecret(secret);
    if (!(await ctx.db.get(taskId))) return;
    for (const r of await ctx.db.query("roles").withIndex("by_task", (q) => q.eq("taskId", taskId)).collect()) await ctx.db.delete(r._id);
    for (const r of roles) await ctx.db.insert("roles", { taskId, ...r });
  },
});

/** People who joined and wait for the agent's first message (with the job's budget – agent only). */
export const waitingHumans = query({
  args: { secret: v.string() },
  handler: async (ctx, { secret }) => {
    checkSecret(secret);
    const task = await ctx.db.query("tasks").order("desc").first();
    if (!task) return [];
    const rows = await ctx.db.query("negotiations").withIndex("by_task", (q) => q.eq("taskId", task._id)).collect();
    const roles = await ctx.db.query("roles").withIndex("by_task", (q) => q.eq("taskId", task._id)).collect();
    return rows
      .filter((n) => n.kind === "human" && n.status === "waiting")
      .map((n) => ({
        _id: n._id,
        adId: n.adId,
        title: n.title,
        sellerName: n.sellerName,
        askingPrice: n.askingPrice,
        budget: task.budget ?? null,
        market: roles.find((r) => r.adId === n.adId)?.market ?? n.askingPrice ?? 0,
        leverage: roles.find((r) => r.adId === n.adId)?.leverage ?? [],
      }));
  },
});

export const claimHuman = mutation({
  args: { secret: v.string(), negotiationId: v.id("negotiations") },
  handler: async (ctx, { secret, negotiationId }) => {
    checkSecret(secret);
    const n = await ctx.db.get(negotiationId);
    if (!n || n.status !== "waiting") return false;
    await ctx.db.patch(negotiationId, { status: "running" });
    return true;
  },
});

/** The player's latest answer, taken once. "gone" if the game was cleared away. */
export const takeReply = mutation({
  args: { secret: v.string(), negotiationId: v.id("negotiations") },
  handler: async (ctx, { secret, negotiationId }) => {
    checkSecret(secret);
    const n = await ctx.db.get(negotiationId);
    if (!n) return "gone" as const;
    if (!n.pendingReply) return null;
    await ctx.db.patch(negotiationId, { pendingReply: null });
    return n.pendingReply;
  },
});

// ---- Real mode: every message to a real seller is a draft until the presenter clicks "Senden" ----

export const startReal = mutation({
  args: {
    secret: v.string(),
    taskId: v.id("tasks"),
    adId: v.string(),
    title: v.string(),
    url: v.string(),
    askingPrice: v.union(v.number(), v.null()),
  },
  handler: async (ctx, { secret, taskId, ...fields }) => {
    checkSecret(secret);
    if (!(await ctx.db.get(taskId))) return null;
    return await ctx.db.insert("negotiations", {
      taskId,
      ...fields,
      sellerName: "Echter Verkäufer",
      kind: "real",
      status: "running",
      lastOffer: null,
      sellerAsk: fields.askingPrice,
      dealPrice: null,
      walkReason: null,
      lines: [],
      pendingText: null,
      conversationUrl: null,
    });
  },
});

/** The agent's next message, waiting for the presenter. */
export const proposeMessage = mutation({
  args: { secret: v.string(), negotiationId: v.id("negotiations"), text: v.string(), offer: v.union(v.number(), v.null()) },
  handler: async (ctx, { secret, negotiationId, text, offer }) => {
    checkSecret(secret);
    const n = await ctx.db.get(negotiationId);
    if (!n || n.kind !== "real") return;
    await ctx.db.patch(negotiationId, { status: "draft", pendingText: text, ...(offer !== null ? { lastOffer: offer } : {}) });
  },
});

/** "draft" (still waiting), "approved" (send it), "discarded", or "gone". */
export const draftState = query({
  args: { secret: v.string(), negotiationId: v.id("negotiations") },
  handler: async (ctx, { secret, negotiationId }) => {
    checkSecret(secret);
    const n = await ctx.db.get(negotiationId);
    if (!n) return "gone" as const;
    const settings = await ctx.db.query("settings").first();
    if (settings?.mode !== "real" || !settings.realConfirmed) return "gone" as const;
    return n.status === "approved" ? ("approved" as const) : n.status === "discarded" ? ("discarded" as const) : ("draft" as const);
  },
});

/** After sending: the message joins the chat, the agent waits for the seller. */
export const markSent = mutation({
  args: {
    secret: v.string(),
    negotiationId: v.id("negotiations"),
    ok: v.boolean(),
    note: v.union(v.string(), v.null()),
    conversationUrl: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { secret, negotiationId, ok, note, conversationUrl }) => {
    checkSecret(secret);
    const n = await ctx.db.get(negotiationId);
    if (!n || n.status !== "approved" || !n.pendingText) return;
    if (!ok) return void (await ctx.db.patch(negotiationId, { status: "failed", walkReason: note }));
    await ctx.db.patch(negotiationId, {
      status: "running",
      lines: [...n.lines, { role: "buyer", text: n.pendingText }],
      pendingText: null,
      walkReason: note,
      ...(conversationUrl ? { conversationUrl } : {}),
    });
  },
});

export const sellerSaid = mutation({
  args: { secret: v.string(), negotiationId: v.id("negotiations"), text: v.string(), price: v.union(v.number(), v.null()) },
  handler: async (ctx, { secret, negotiationId, text, price }) => {
    checkSecret(secret);
    const n = await ctx.db.get(negotiationId);
    if (!n) return;
    await ctx.db.patch(negotiationId, { lines: [...n.lines, { role: "seller", text }], ...(price !== null ? { sellerAsk: price } : {}) });
  },
});

export const conversationOf = query({
  args: { secret: v.string(), negotiationId: v.id("negotiations") },
  handler: async (ctx, { secret, negotiationId }) => {
    checkSecret(secret);
    const n = await ctx.db.get(negotiationId);
    return n ? { url: n.conversationUrl ?? null, listingUrl: n.url ?? null, lines: n.lines } : null;
  },
});

/** Real mode sends at once – unless the presenter pressed "Stopp" or left the real mode. */
export const autoSend = mutation({
  args: { secret: v.string(), negotiationId: v.id("negotiations"), text: v.string(), offer: v.union(v.number(), v.null()) },
  handler: async (ctx, { secret, negotiationId, text, offer }) => {
    checkSecret(secret);
    const n = await ctx.db.get(negotiationId);
    if (!n || n.kind !== "real") return "gone" as const;
    const settings = await ctx.db.query("settings").first();
    if (settings?.mode !== "real" || !settings.realConfirmed) return "gone" as const;
    if (settings.realStopped) return "stopped" as const;
    await ctx.db.patch(negotiationId, { status: "approved", pendingText: text, ...(offer !== null ? { lastOffer: offer } : {}) });
    return "send" as const;
  },
});

/** The login state the dashboard asked for ("requested" = open the login window). */
export const loginRequest = query({
  args: { secret: v.string() },
  handler: async (ctx, { secret }) => {
    checkSecret(secret);
    return (await ctx.db.query("settings").first())?.login ?? "unknown";
  },
});

export const setLogin = mutation({
  args: {
    secret: v.string(),
    state: v.union(v.literal("no"), v.literal("open"), v.literal("ok"), v.literal("failed")),
  },
  handler: async (ctx, { secret, state }) => {
    checkSecret(secret);
    const row = await ctx.db.query("settings").first();
    if (row) await ctx.db.patch(row._id, { login: state });
    else await ctx.db.insert("settings", { mode: "ai", realConfirmed: false, login: state });
  },
});
