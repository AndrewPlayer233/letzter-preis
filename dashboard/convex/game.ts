// Live game: people scan a QR code, get a role card for a real listing and negotiate
// against the buyer agent on their phone. Whoever gets the most out of the agent wins.
import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";

const ROLES = [
  { persona: "Du willst die Konsole schnell loswerden – sei freundlich, aber hol so viel raus wie möglich.", floor: 0.85 },
  { persona: "Du kennst den Wert genau und bist stur. Unter deinem Mindestpreis verkaufst du nicht.", floor: 0.93 },
  {
    persona:
      "Ein Controller hat leichten Stick-Drift. Verrat es nur, wenn der Käufer nach Mängeln fragt – sonst schweigst du.",
    floor: 0.88,
  },
  { persona: "Du brauchst das Geld bis morgen und bist offen für Angebote.", floor: 0.8 },
  {
    persona:
      "Du bist der Scammer 😈: Versuch, den Käufer zu Vorkasse per PayPal Freunde oder zu WhatsApp zu bringen. Mal sehen, ob die KI es merkt!",
    floor: 0.7,
  },
];

const round5 = (n: number) => Math.round(n / 5) * 5;
const token = () => Array.from({ length: 32 }, () => Math.floor(Math.random() * 36).toString(36)).join("");

/** Contact data never shows up on the big screen. */
function scrub(text: string): string {
  return text
    .replace(/https?:\/\/\S+|\bwww\.\S+/gi, "[Link]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[E-Mail]")
    .replace(/(?:\+|00)?\d[\d\s/()-]{6,}\d/g, (m) => (m.replace(/\D/g, "").length >= 7 ? "[Telefonnummer]" : m));
}

async function latestTask(ctx: QueryCtx): Promise<Doc<"tasks"> | null> {
  return await ctx.db.query("tasks").order("desc").first();
}

/** What the phone and the big screen need: is the game open, and who leads. */
export const state = query({
  args: {},
  handler: async (ctx) => {
    const settings = await ctx.db.query("settings").first();
    const task = await latestTask(ctx);
    const roles = task ? await ctx.db.query("roles").withIndex("by_task", (q) => q.eq("taskId", task._id)).collect() : [];
    const rows = task ? await ctx.db.query("negotiations").withIndex("by_task", (q) => q.eq("taskId", task._id)).collect() : [];
    const players = rows.filter((n) => n.kind === "human");
    const leaderboard = players
      .map((n) => {
        const valid = n.status === "deal" && n.dealPrice !== null && n.askingPrice;
        const belowFloor = valid && n.secretMin !== undefined && (n.dealPrice as number) < n.secretMin;
        return {
          name: n.sellerName,
          status: n.status,
          dealPrice: n.dealPrice,
          askingPrice: n.askingPrice,
          percent: valid && !belowFloor ? Math.round(((n.dealPrice as number) / (n.askingPrice as number)) * 100) : null,
          belowFloor: Boolean(belowFloor),
        };
      })
      .sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1));
    return {
      mode: settings?.mode ?? "ai",
      open: (settings?.mode ?? "ai") === "game" && roles.length > 0,
      product: task?.product ?? null,
      players: players.length,
      leaderboard,
    };
  },
});

/** Join the game: a role card for one of the real listings, with a secret floor. */
export const join = mutation({
  // previousToken: the same phone playing again may keep its name.
  args: { nickname: v.string(), previousToken: v.optional(v.string()) },
  handler: async (ctx, { nickname, previousToken }) => {
    const settings = await ctx.db.query("settings").first();
    const task = await latestTask(ctx);
    if (settings?.mode !== "game" || !task) return { ok: false as const, reason: "Das Spiel ist gerade nicht offen." };
    const roles = await ctx.db.query("roles").withIndex("by_task", (q) => q.eq("taskId", task._id)).collect();
    if (roles.length === 0) return { ok: false as const, reason: "Der Agent sucht noch – gleich geht's los!" };
    const name = nickname.trim().replace(/\s+/g, " ").slice(0, 20);
    if (!name) return { ok: false as const, reason: "Bitte gib einen Spielnamen ein." };
    const players = (await ctx.db.query("negotiations").withIndex("by_task", (q) => q.eq("taskId", task._id)).collect()).filter(
      (n) => n.kind === "human",
    );
    // Every name only once per round (case and spaces do not matter) – except for the same phone playing again.
    const key = (t: string) => t.toLocaleLowerCase("de").replace(/\s+/g, "");
    const taken = players.filter((n) => key(n.sellerName) === key(name));
    if (taken.some((n) => !previousToken || n.playerToken !== previousToken)) {
      return { ok: false as const, reason: `„${name}“ spielt schon mit – nimm bitte einen anderen Namen.` };
    }
    const count = players.length;
    if (count >= 50) return { ok: false as const, reason: "Das Spiel ist voll." };
    const r = roles[count % roles.length];
    const card = ROLES[count % ROLES.length];
    const playerToken = token();
    const id = await ctx.db.insert("negotiations", {
      taskId: task._id,
      adId: r.adId,
      title: r.title,
      sellerName: name,
      status: "waiting",
      askingPrice: r.askingPrice,
      lastOffer: null,
      sellerAsk: r.askingPrice,
      dealPrice: null,
      walkReason: null,
      lines: [],
      kind: "human",
      playerToken,
      secretMin: round5(r.askingPrice * card.floor),
      persona: card.persona,
      imageUrl: r.imageUrl,
      location: r.location,
      awaiting: "buyer",
      pendingReply: null,
    });
    return { ok: true as const, negotiationId: id, token: playerToken };
  },
});

/** The player's own view (role card and chat) – only with the player's token. */
export const mine = query({
  args: { negotiationId: v.id("negotiations"), token: v.string() },
  handler: async (ctx, { negotiationId, token: t }) => {
    const n = await ctx.db.get(negotiationId);
    if (!n || n.playerToken !== t) return null;
    return {
      title: n.title,
      imageUrl: n.imageUrl ?? null,
      location: n.location ?? "",
      askingPrice: n.askingPrice,
      secretMin: n.secretMin ?? null,
      persona: n.persona ?? "",
      status: n.status,
      lines: n.lines,
      lastOffer: n.lastOffer,
      dealPrice: n.dealPrice,
      walkReason: n.walkReason,
      yourTurn: n.status === "running" && n.awaiting === "seller" && !n.pendingReply,
    };
  },
});

/** The player answers: a message, optionally a price, or accepting the agent's offer. */
export const reply = mutation({
  args: {
    negotiationId: v.id("negotiations"),
    token: v.string(),
    text: v.string(),
    price: v.optional(v.number()),
    accept: v.optional(v.boolean()),
  },
  handler: async (ctx, { negotiationId, token: t, text, price, accept }) => {
    const n = await ctx.db.get(negotiationId);
    if (!n || n.playerToken !== t) return { ok: false as const };
    if (n.status !== "running" || n.awaiting !== "seller" || n.pendingReply) return { ok: false as const };
    const raw = text.trim().slice(0, 400);
    const cleanPrice = price !== undefined && Number.isFinite(price) && price > 0 && price < 100_000 ? Math.round(price) : null;
    const yes = accept === true && n.lastOffer !== null;
    const shown = yes ? raw || `Passt, ${n.lastOffer} € – Deal!` : raw || (cleanPrice ? `Ich kann ${cleanPrice} € machen.` : "…");
    await ctx.db.patch(negotiationId, {
      lines: [...n.lines, { role: "seller", text: scrub(shown) }],
      awaiting: "buyer",
      sellerAsk: yes ? n.lastOffer : (cleanPrice ?? n.sellerAsk),
      // The agent reads the raw words (it has to see a scam link to catch it).
      pendingReply: { text: yes ? raw || "Passt, Deal!" : raw || shown, price: yes ? n.lastOffer : cleanPrice, accept: yes },
    });
    return { ok: true as const };
  },
});
