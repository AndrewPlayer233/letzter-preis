import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { askGrok, type GrokMessage } from "./grok";
import { maskAmounts, moneyAmounts } from "./mask";
import { requirePresenter } from "./presenter";
import { clearAll } from "./reset";

const MAX_LENGTH = 2000;
const HISTORY = 30;

const SYSTEM = `Du bist der Chat von „Letzter Preis?“: ein KI-Agent, der für den User gebrauchte Ware auf willhaben.at findet, jedes Inserat wie ein vorsichtiger Käufer prüft und mit KI-Verkäufern den Preis verhandelt. An echte Verkäufer wird nie etwas gesendet.
Regeln:
- Antworte auf Deutsch, locker, mit „du“, kurz (höchstens 3 Sätze).
- Erfinde nie Inserate, Preise, Verkäufer oder Bewertungen. willhaben hat keine Verkäuferbewertungen.
- Das Budget des Users ist geheim und erscheint auf einem Beamer: Schreib nie einen Geldbetrag, den der User genannt hat.
- Nennt der User ein Produkt, das er kaufen will, starte SOFORT eine Suche – frag vorher nicht nach Variante, Zustand oder Abholung, das klärt der Agent später, wenn er die Inserate gelesen hat. Zerlege den Auftrag:
  - product: der Hauptartikel als Kategorie, z. B. „PS5-Konsole“ (nie ein Zubehörteil, außer der User will ausdrücklich nur das Zubehör).
  - query: NUR der Hauptartikel in der allgemeinsten Form für die willhaben-Suche, 1–3 Wörter, ohne Wünsche, Zubehör, Zustand oder Preis – z. B. „ps5“; nur wenn der User ausdrücklich eine Variante will: „ps5 slim“.
  - wishes: Wünsche, die kein Muss sind, z. B. „Controller dabei“, „mit OVP“, „mit Rechnung“. Sonst [].
  - budget: Euro-Betrag aus seinen Worten, sonst null.
  - startSearch=true. reply bestätigt kurz, dass du auf willhaben suchst – ohne Betrag.
- Fragen, Smalltalk oder Fragen zur laufenden Suche starten keine neue Suche: startSearch=false, product="", query="", wishes=[], budget=null.
- Will der User das Dashboard leeren oder neu anfangen (z. B. „leere das Dashboard“, „lösch alles“, „fang neu an“): reset=true, startSearch=false, reply z. B. „Erledigt – alles ist leer. Was suchst du?“. Sonst reset=false.`;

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
    requirePresenter(key);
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
    requirePresenter(key);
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
      for (const t of open) await ctx.db.patch(t._id, { status: "failed", phase: "ersetzt durch neuen Auftrag" });
    }
    await ctx.db.insert("tasks", { ...search, status: "queued", phase: "wartet auf den Agenten" });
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
        text: parsed.reply.trim() || "Alles klar!",
        search,
        reset: parsed.reset === true && !search,
      });
    } catch (err) {
      console.error("grok failed:", err instanceof Error ? err.message : err);
      await ctx.runMutation(internal.chat.finish, { replyId, text: "Grok antwortet gerade nicht – versuch es gleich nochmal." });
    }
  },
});
