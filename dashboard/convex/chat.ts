import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { askGrok, type GrokMessage } from "./grok";
import { maskAmounts, moneyAmounts } from "./mask";
import { requirePresenterInRealMode } from "./presenter";
import { clearAll } from "./reset";

const MAX_LENGTH = 2000;
const HISTORY = 30;

const SYSTEM = `You are the chat of "Letzter Preis?" ("Last price?"): an AI agent that finds used goods for the user on willhaben.at (Austrian classifieds), checks every listing like a careful buyer and negotiates the price with AI sellers. Nothing is ever sent to real sellers.
Rules:
- Always reply in English, casual and friendly, short (at most 3 sentences) – also when the user writes German. Understand requests in German and English alike.
- Never invent listings, prices, sellers or ratings. willhaben has no seller ratings.
- The user's budget is secret and the chat is shown on a projector: never write an amount of money the user named.
- If the user names a product they want to buy, start a search IMMEDIATELY – do not ask about variant, condition or pickup first; the agent clarifies that later, once it has read the listings. Break the request down:
  - product: the main item as a category, e.g. "PS5 console" (never an accessory, unless the user explicitly wants only the accessory).
  - query: ONLY the main item in its most general form for the willhaben search, 1–3 words, without wishes, accessories, condition or price – e.g. "ps5"; only if the user explicitly wants a variant: "ps5 slim". willhaben listings are German: model names stay as they are ("ps5", "iphone 13"), a generic item goes in German (e.g. "fahrrad" for "bike").
  - wishes: wishes that are not a must, in English, e.g. "controller included", "with original box", "with receipt". Otherwise [].
  - budget: the euro amount from the user's words, otherwise null – e.g. "PS5 for 550 €", "under 380 euros", "max 450", "up to 500", "PS5 für 550 €", "für unter 380 €", "höchstens 450 Euro", "bis 500" all give a budget.
  - startSearch=true. reply briefly confirms that you are searching willhaben – without the amount.
- Questions, small talk or questions about the running search do not start a new search: startSearch=false, product="", query="", wishes=[], budget=null.
- If the user wants to empty the dashboard or start over (e.g. "clear the dashboard", "delete everything", "start over", "leere das Dashboard", "lösch alles", "fang neu an"): reset=true, startSearch=false, reply e.g. "Done – everything is cleared. What are you looking for?". Otherwise reset=false.`;

const REPLY_SCHEMA = {
  type: "object",
  properties: {
    reply: { type: "string" },
    startSearch: { type: "boolean" },
    product: { type: "string" },
    query: { type: "string" },
    budget: { type: ["number", "null"] },
    wishes: { type: "array", items: { type: "string" } },
    reset: { type: "boolean" },
  },
  required: ["reply", "startSearch", "product", "query", "budget", "wishes", "reset"],
  additionalProperties: false,
};

type Reply = {
  reply: string;
  startSearch: boolean;
  product: string;
  query: string;
  budget: number | null;
  wishes?: string[];
  reset: boolean;
};

/** Chat for the screen: amounts the user named stay hidden everywhere. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("messages").order("desc").take(100);
    rows.reverse();
    const amounts = rows.filter((m) => m.role === "user").flatMap((m) => moneyAmounts(m.text));
    return await Promise.all(
      rows.map(async (m) => {
        const q = m.questionId ? await ctx.db.get(m.questionId) : null;
        return {
          _id: m._id,
          role: m.role,
          pending: m.pending ?? false,
          text: maskAmounts(m.text, amounts),
          question: q ? { id: q._id, answer: q.answer } : null,
        };
      }),
    );
  },
});

export const send = mutation({
  args: { text: v.string(), key: v.string() },
  handler: async (ctx, { text, key }) => {
    await requirePresenterInRealMode(ctx, key);
    const clean = text.trim().slice(0, MAX_LENGTH);
    if (!clean) return { ok: false as const, reason: "empty" };
    const busy = await ctx.db
      .query("messages")
      .order("desc")
      .take(5)
      .then((rows) => rows.some((m) => m.pending));
    if (busy) return { ok: false as const, reason: "busy" };

    await ctx.db.insert("messages", { role: "user", text: clean });
    const replyId = await ctx.db.insert("messages", { role: "assistant", text: "", pending: true });
    await ctx.scheduler.runAfter(0, internal.chat.reply, { replyId, userText: clean });
    return { ok: true as const };
  },
});

/** Fresh start: chat, jobs, hits, negotiations and the browser picture. */
export const clear = mutation({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    await requirePresenterInRealMode(ctx, key);
    await clearAll(ctx);
  },
});

export const history = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("messages").order("desc").take(HISTORY + 1);
    return rows
      .reverse()
      .filter((m) => !m.pending && m.text)
      .map((m) => ({ role: m.role, content: m.text }));
  },
});

export const finish = internalMutation({
  args: {
    replyId: v.id("messages"),
    text: v.string(),
    search: v.optional(
      v.object({ product: v.string(), query: v.string(), budget: v.optional(v.number()), wishes: v.optional(v.array(v.string())) }),
    ),
    reset: v.optional(v.boolean()),
  },
  handler: async (ctx, { replyId, text, search, reset }) => {
    // Asked in the chat: empty everything, only the confirmation stays.
    if (reset) await clearAll(ctx, replyId);
    await ctx.db.patch(replyId, { text, pending: false });
    if (!search) return;
    // A new job replaces any job that has not finished yet.
    for (const status of ["queued", "running"] as const) {
      const open = await ctx.db.query("tasks").withIndex("by_status", (q) => q.eq("status", status)).collect();
      for (const t of open) await ctx.db.patch(t._id, { status: "failed", phase: "replaced by a new request" });
    }
    await ctx.db.insert("tasks", { ...search, status: "queued", phase: "waiting for the agent" });
  },
});

/** The budget from Grok, or the first amount the user wrote if Grok missed it. */
export function budgetFrom(reply: Reply, userText: string): number | undefined {
  if (typeof reply.budget === "number" && reply.budget > 0) return Math.round(reply.budget);
  const [first] = moneyAmounts(userText);
  return first ? Number(first) : undefined;
}

export const reply = internalAction({
  args: { replyId: v.id("messages"), userText: v.string() },
  handler: async (ctx, { replyId, userText }) => {
    const past = await ctx.runQuery(internal.chat.history, {});
    const messages: GrokMessage[] = [{ role: "system", content: SYSTEM }, ...past];
    try {
      const raw = await askGrok(messages, { name: "chat_reply", schema: REPLY_SCHEMA });
      const parsed = JSON.parse(raw) as Reply;
      let search: { product: string; query: string; budget?: number; wishes?: string[] } | undefined;
      if (parsed.startSearch && parsed.query.trim()) {
        const wishes = (parsed.wishes ?? []).map((w) => w.trim()).filter(Boolean).slice(0, 5);
        search = { product: parsed.product.trim() || parsed.query.trim(), query: parsed.query.trim(), ...(wishes.length ? { wishes } : {}) };
        const budget = budgetFrom(parsed, userText);
        if (budget) search.budget = budget; // never an undefined field in Convex args
      }
      await ctx.runMutation(internal.chat.finish, {
        replyId,
        text: parsed.reply.trim() || "Got it!",
        search,
        reset: parsed.reset === true && !search,
      });
    } catch (err) {
      console.error("grok failed:", err instanceof Error ? err.message : err);
      await ctx.runMutation(internal.chat.finish, { replyId, text: "Grok isn't answering right now – please try again in a moment." });
    }
  },
});
