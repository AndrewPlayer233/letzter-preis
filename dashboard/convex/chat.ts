import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { askGrok, type GrokMessage } from "./grok";
import { maskAmounts, moneyAmounts } from "./mask";

const MAX_LENGTH = 2000;
const HISTORY = 30;

const SYSTEM = `Du bist der Chat von „Letzter Preis?“: ein KI-Agent, der für den User gebrauchte Ware auf willhaben.at findet, jedes Inserat wie ein vorsichtiger Käufer prüft und mit KI-Verkäufern den Preis verhandelt. An echte Verkäufer wird nie etwas gesendet.
Regeln:
- Antworte auf Deutsch, locker, mit „du“, kurz (höchstens 3–4 Sätze).
- Erfinde nie Inserate, Preise, Verkäufer oder Bewertungen. willhaben hat keine Verkäuferbewertungen.
- Das Budget des Users ist geheim und erscheint auf einem Beamer: Wiederhole nie einen Geldbetrag, den der User genannt hat.
- Die Suche und Verhandlung startet bald direkt aus diesem Chat. Bis dahin hilfst du beim Formulieren des Auftrags (Produkt, Variante, Zustand, Abholung).`;

/** Chat for the screen: amounts the user named stay hidden everywhere. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("messages").order("desc").take(100);
    rows.reverse();
    const amounts = rows.filter((m) => m.role === "user").flatMap((m) => moneyAmounts(m.text));
    return rows.map((m) => ({
      _id: m._id,
      role: m.role,
      pending: m.pending ?? false,
      text: maskAmounts(m.text, amounts),
    }));
  },
});

export const send = mutation({
  args: { text: v.string() },
  handler: async (ctx, { text }) => {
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
    await ctx.scheduler.runAfter(0, internal.chat.reply, { replyId });
    return { ok: true as const };
  },
});

export const clear = mutation({
  args: {},
  handler: async (ctx) => {
    for (const m of await ctx.db.query("messages").collect()) await ctx.db.delete(m._id);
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
  args: { replyId: v.id("messages"), text: v.string() },
  handler: async (ctx, { replyId, text }) => {
    await ctx.db.patch(replyId, { text, pending: false });
  },
});

export const reply = internalAction({
  args: { replyId: v.id("messages") },
  handler: async (ctx, { replyId }) => {
    const past = await ctx.runQuery(internal.chat.history, {});
    const messages: GrokMessage[] = [{ role: "system", content: SYSTEM }, ...past];
    let text: string;
    try {
      text = await askGrok(messages);
    } catch (err) {
      console.error("grok failed:", err instanceof Error ? err.message : err);
      text = "Grok antwortet gerade nicht – versuch es gleich nochmal.";
    }
    await ctx.runMutation(internal.chat.finish, { replyId, text });
  },
});
