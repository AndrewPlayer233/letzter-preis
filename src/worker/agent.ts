// The local agent: waits for jobs from the dashboard chat, searches willhaben
// in its own background Chrome and streams what it sees to the Chrome panel.
//   npm run agent              (Chrome hidden)
//   npm run agent -- --sichtbar (Chrome window visible, e.g. to accept cookies once)
import { ConvexClient } from "convex/browser";
import { leverageFrom } from "../leverage.ts";
import { anyApi } from "convex/server";
import { captureFrame, openBrowser, scrollSlowly, streamFrames } from "../browser/chrome.ts";
import { DEFAULT_VIEWPORT, sameSize, viewportFor, type Size } from "../browser/viewport.ts";
import { readListing, type JsonModel, type Steckbrief } from "../check.ts";
import { pickForReading, rateHits, type RatableHit } from "../rating.ts";
import { detailUrlFor, parseDetail, type ListingDetail } from "../willhaben/detail.ts";
import type { TextModel } from "../model.ts";
import { negotiateWithAiSellers, negotiateWithHuman, type Candidate, type Hooks } from "./negotiate.ts";
import { sendApprovedMessage, visibleLogin } from "../browser/send.ts";
import { readSellerReply } from "../browser/inbox.ts";
import { isRelevant, nextDataFromHtml, parseSearch, searchUrl, type SearchHit } from "../willhaben/search.ts";
import { generalQuery, mainQuery } from "../willhaben/query.ts";

try {
  process.loadEnvFile(".env");
} catch {
  // no .env – fall back to the environment
}
const convexUrl = process.env.CONVEX_URL;
const secret = process.env.AGENT_SECRET;
if (!convexUrl || !secret) {
  console.error("CONVEX_URL and AGENT_SECRET are missing in .env");
  process.exit(1);
}

type Task = { _id: string; product: string; query: string; budget?: number; wishes?: string[] };

const READ_LIMIT = 10; // the cheapest candidates are read closely
const READ_AT_ONCE = 4;
const SHOW_IN_CHROME = 4;
const HEADERS = {
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
  "accept-language": "de-AT,de;q=0.9",
};

/** Runs at most `limit` jobs at the same time, keeps the order of the results. */
async function mapLimit<T, R>(items: readonly T[], limit: number, job: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await job(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const api = anyApi;
const client = new ConvexClient(convexUrl);
const visible = process.argv.includes("--sichtbar");
const PROFILE = ".browser-profile";
// Both change only for the willhaben login (the background Chrome is closed meanwhile).
let browser = await openBrowser({ profileDir: PROFILE, visible });
let page = browser.page;

let caption = "";
const sendFrame = (image: string, url: string) => client.mutation(api.agent.frame, { secret, image, url, caption });
const update = (taskId: string, fields: { status?: string; phase?: string }) =>
  client.mutation(api.agent.update, { secret, taskId, ...fields });
// Every message belongs to its job: once the dashboard is emptied, an old job stays silent.
const say = (text: string, taskId: string) => client.mutation(api.agent.say, { secret, text, taskId });
const alive = (taskId: string) => client.query(api.agent.alive, { secret, taskId }).catch(() => true) as Promise<boolean>;
/** Thrown when the dashboard was emptied (new start or another mode) while a job ran. */
class Gone extends Error {}
const patch = (taskId: string, patches: Record<string, unknown>[]) =>
  client.mutation(api.agent.patchListings, { secret, taskId, patches });

// Grok runs through Convex: the xAI key never has to be on this laptop.
const model: JsonModel = {
  completeJson: (system, user, schemaName, schema) =>
    client.action(api.agent.grok, { secret, system, user, schemaName, schema, temperature: 0.2 }) as Promise<string>,
};
const textModel: TextModel = {
  complete: (system, user) => client.action(api.agent.grok, { secret, system, user, temperature: 0.6 }) as Promise<string>,
};

const NEGOTIATE_WITH = 5;
const ASK_TIMEOUT_MS = 120_000; // two minutes, then the agent leaves that seller

async function searchDirect(keyword: string): Promise<SearchHit[]> {
  const res = await fetch(searchUrl(keyword), { headers: HEADERS, signal: AbortSignal.timeout(10_000) });
  return parseSearch(nextDataFromHtml(await res.text()));
}

// "Clear all" (or another mode) deletes the running job – then everything stops at once:
// the page load in Chrome is cut, no listing is read on, no negotiation goes on.
let jobGone = false;
function stillThere() {
  if (jobGone) throw new Gone();
}
function watchJob(taskId: string): () => void {
  jobGone = false;
  return client.onUpdate(api.agent.alive, { secret, taskId }, (alive: boolean | null) => {
    if (alive !== false || jobGone) return;
    jobGone = true;
    console.log("  Dashboard cleared – stopping the job now.");
    void page.goto("about:blank").catch(() => {}); // interrupts a running page load at once
  });
}

/** Searches in the visible Chrome (the picture on the dashboard). */
async function searchInChrome(keyword: string): Promise<SearchHit[]> {
  await page.goto(searchUrl(keyword), { waitUntil: "domcontentloaded", timeout: 25_000 });
  stillThere();
  await page.waitForTimeout(1_000);
  stillThere();
  try {
    return parseSearch(nextDataFromHtml(await page.content()));
  } catch {
    // The page did not carry the data – read the same address once directly.
    return await searchDirect(keyword);
  }
}

const ENOUGH_HITS = 12;

/**
 * Only the main item goes into the search words. Too few hits (unusual wording)?
 * Search the general word too and keep what matches the main item.
 */
async function search(main: string): Promise<SearchHit[]> {
  let hits = (await searchInChrome(main)).filter((h) => isRelevant(h.title, main));
  stillThere();
  const general = generalQuery(main);
  if (hits.length < ENOUGH_HITS && general !== main) {
    const more = (await searchDirect(general).catch(() => [])).filter((h) => isRelevant(h.title, main));
    const seen = new Set(hits.map((h) => h.adId));
    hits = [...hits, ...more.filter((h) => !seen.has(h.adId))];
  }
  return hits;
}

type Rated = RatableHit & { url: string; skip: string | null };

/** Opens a few of the listings in the visible Chrome, so you can watch the agent read. */
async function showInChrome(list: readonly Rated[]) {
  for (const h of list) {
    if (jobGone) return;
    caption = `Reading: ${h.title}`;
    try {
      await page.goto(h.url, { waitUntil: "domcontentloaded", timeout: 20_000 });
      await page.waitForTimeout(700);
      await scrollSlowly(page, 4, 280, 650);
    } catch {
      // the next listing is shown anyway
    }
  }
}

/** Reads the cheapest candidates like a careful buyer, then rates everything again. */
async function readClosely(task: Task, rated: readonly Rated[]): Promise<(Candidate & { skip: string | null })[]> {
  await update(task._id, { phase: "reading the listings closely" });
  // Closest to the budget first (the budget itself never leaves this process).
  const toRead = pickForReading(rated, task.budget, READ_LIMIT);
  await patch(task._id, toRead.map((h) => ({ adId: h.adId, checked: "pending" })));

  const chrome = showInChrome(toRead.slice(0, SHOW_IN_CHROME));
  const read = await mapLimit(toRead, READ_AT_ONCE, async (h) => {
    stillThere(); // no further listing is read (and no Grok call made) once the dashboard is cleared
    let detail: ListingDetail | null = null;
    let steckbrief: Steckbrief | null = null;
    try {
      const res = await fetch(detailUrlFor(h.url), { headers: HEADERS, signal: AbortSignal.timeout(10_000) });
      detail = parseDetail(nextDataFromHtml(await res.text()));
      steckbrief = await readListing(model, {
        query: task.query,
        wishes: task.wishes,
        title: h.title,
        price: h.price,
        description: detail.description,
      });
    } catch (err) {
      console.error(`  could not read “${h.title}”:`, err instanceof Error ? err.message : err);
    }
    await patch(task._id, [
      {
        adId: h.adId,
        checked: steckbrief ? "done" : "failed",
        ...(detail ? { memberSince: detail.memberSince, activeAds: detail.activeAds } : {}),
        ...(steckbrief ? { steckbrief } : {}),
      },
    ]).catch(() => {});
    return { adId: h.adId, detail, steckbrief };
  });
  await chrome;

  // Everything known now: rate all listings again (the market price too).
  const byAd = new Map(read.map((r) => [r.adId, r]));
  const enriched: RatableHit[] = rated.map((h) => {
    const r = byAd.get(h.adId);
    return {
      ...h,
      paylivery: h.paylivery || Boolean(r?.detail?.paylivery),
      photoCount: Math.max(h.photoCount, r?.detail?.photoCount ?? 0),
      ...(r?.detail ? { detail: r.detail } : {}),
      ...(r?.steckbrief ? { steckbrief: r.steckbrief } : {}),
    };
  });
  const ratings = rateHits(enriched, task.query);
  await patch(
    task._id,
    ratings.map((r) => ({ adId: r.adId, safety: r.safety, safetyLabel: r.label, reasons: r.reasons, skip: r.skip })),
  );

  const before = new Set(rated.filter((h) => h.skip).map((h) => h.adId));
  const titles = new Map(rated.map((h) => [h.adId, h.title]));
  const newlyOut = ratings.filter((r) => r.skip && !before.has(r.adId));
  const best = ratings.filter((r) => !r.skip).sort((a, b) => b.safety - a.safety)[0];
  const okCount = read.filter((r) => r.steckbrief).length;
  const out = newlyOut.length
    ? `I also sorted out ${newlyOut.length}: ${newlyOut
        .slice(0, 3)
        .map((r) => `“${titles.get(r.adId)}” (${r.skip})`)
        .join(", ")}.`
    : "No more had to be sorted out.";
  await say(
    `I read ${okCount} listings closely. ${out}${best ? ` The safest looks like “${titles.get(best.adId)}” (${best.safety}/100).` : ""}`,
    task._id,
  );
  const skipOf = new Map(ratings.map((r) => [r.adId, r.skip]));
  return enriched.map((h, i) => ({ ...h, url: rated[i].url, skip: skipOf.get(h.adId) ?? null }));
}

/** The agent asks you (in the dashboard chat, with two buttons); no answer in time means: leave. */
async function askHost(negotiationId: string, question: string): Promise<string | null> {
  const qid = await client.mutation(api.agent.ask, { secret, negotiationId, text: `❓ ${question}` });
  if (!qid) return null;
  const until = Date.now() + ASK_TIMEOUT_MS;
  while (Date.now() < until) {
    const answer = await client.query(api.agent.answerOf, { secret, questionId: qid }).catch(() => null);
    if (answer === "weiter") return "weiter";
    if (answer === "aussteigen") return null;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return null;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/** Mode "AI sellers": an AI seller plays each of the best listings; the agent negotiates with all at once. */
async function negotiate(task: Task, listings: readonly (Candidate & { skip: string | null })[]) {
  const candidates = pickForReading(listings, task.budget, NEGOTIATE_WITH).filter((c) => c.price !== null);
  if (candidates.length === 0) return;
  const market = median(listings.filter((l) => !l.skip && l.price !== null).map((l) => l.price as number));
  const budget = task.budget ?? market; // without a budget, the market price is the limit
  await update(task._id, { phase: "negotiating with the sellers" });
  caption = `Negotiating with ${candidates.length} sellers at once`;
  await sendFrame(await captureFrame(page), page.url()).catch(() => {});

  const hooks: Hooks = {
    start: async (c, sellerName) => {
      stillThere();
      const id = (await client.mutation(api.agent.startNegotiation, {
        secret,
        taskId: task._id,
        adId: c.adId,
        title: c.title,
        sellerName,
        askingPrice: c.price,
      })) as string | null;
      if (!id) throw new Gone();
      return id;
    },
    line: async (id, line, prices) => {
      stillThere(); // a cleared dashboard ends every AI negotiation at its next message
      await client.mutation(api.agent.addLine, { secret, negotiationId: id, line, ...prices });
    },
    finish: async (id, o) => {
      await client.mutation(api.agent.finishNegotiation, {
        secret,
        negotiationId: id,
        status: o.status,
        dealPrice: o.dealPrice,
        walkReason: o.walkReason,
        lines: o.lines,
      });
    },
    ask: (id, question) => askHost(id, question),
  };

  const outcomes = await negotiateWithAiSellers({
    candidates,
    budget,
    marketPrice: market,
    buyerModel: textModel,
    sellerModel: textModel,
    hooks,
  });

  const deals = outcomes
    .map((o, i) => ({ o, c: candidates[i] }))
    .filter((x) => x.o.status === "deal" && x.o.dealPrice !== null)
    .sort((a, b) => (a.o.dealPrice as number) - (b.o.dealPrice as number));
  const scams = outcomes.filter((o) => o.status === "scam").length;
  const best = deals[0];
  console.log(`  Negotiations: ${deals.length} deals, ${scams} scams, ${outcomes.length - deals.length - scams} without agreement`);
  await say(
    best
      ? `Done negotiating: ${deals.length} ${deals.length === 1 ? "deal" : "deals"}${scams ? `, ${scams} ${scams === 1 ? "scam" : "scams"} detected` : ""}. Best deal: “${best.c.title}” for ${best.o.dealPrice} € instead of ${best.c.price} €. Nothing was sent to real sellers – those were AI sellers.`
      : `Done negotiating – unfortunately no deal within your range${scams ? `, but ${scams} ${scams === 1 ? "scam" : "scams"} detected` : ""}. Want to adjust the budget?`,
    task._id,
  );
}

/** Mode "live game": the best listings become role cards; people join by QR code. */
async function openGame(task: Task, read: readonly (Candidate & { skip: string | null })[]) {
  const open = read.filter((l) => !l.skip && l.price !== null);
  const picks = pickForReading(open, task.budget, 6);
  if (picks.length === 0) {
    await say("I couldn't find suitable listings for a live game right now. Want to search for something else?", task._id);
    await update(task._id, { status: "done", phase: "" });
    return;
  }
  const market = median(open.map((l) => l.price as number));
  await client.mutation(api.agent.createRoles, {
    secret,
    taskId: task._id,
    roles: picks.map((p) => {
      const shown = p as unknown as { imageUrl: string | null; location: string };
      return {
        adId: p.adId,
        title: p.title,
        imageUrl: shown.imageUrl ?? null,
        askingPrice: p.price as number,
        location: shown.location ?? "",
        market,
        leverage: leverageFrom(p.steckbrief),
      };
    }),
  });
  await update(task._id, { phase: "live game: waiting for sellers via QR code" });
  await say(
    `The live game is open! Scan the QR code and become the seller of one of the ${picks.length} real listings. Whoever gets the highest share of the asking price out of me wins – everyone gets one try. 😄`,
    task._id,
  );
}

// Chrome is used by one real-mode step at a time (sending or reading a chat).
let chromeQueue: Promise<unknown> = Promise.resolve();
function withChrome<T>(label: string, job: () => Promise<T>, frames = true): Promise<T> {
  const run = chromeQueue.then(async () => {
    caption = label;
    // No live picture for login steps: your profile page never reaches the public dashboard.
    const stop = frames ? streamFrames(page, sendFrame) : () => {};
    try {
      return await job();
    } finally {
      stop();
      caption = "";
    }
  });
  chromeQueue = run.catch(() => {});
  return run;
}

class Discarded extends Error {}
class SendFailed extends Error {}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const REPLY_POLL_MS = 60_000;
const INBOX_URL = "https://www.willhaben.at/iad/myprofile/chat";
const REPLY_WAIT_MS = 60 * 60_000; // a real seller may take a while

/** One message to a real seller: the agent sends it at once – unless "Stop" was pressed. */
async function sendToSeller(id: string, title: string, url: string, text: string, offer: number | null) {
  const state = (await client.mutation(api.agent.autoSend, { secret, negotiationId: id, text, offer })) as string;
  if (state === "gone") throw new Gone();
  if (state !== "send") throw new Discarded(); // stopped in the dashboard
  const conv = (await client.query(api.agent.conversationOf, { secret, negotiationId: id })) as { url: string | null } | null;
  const target = conv?.url ?? url; // answers go into the chat once there is one
  console.log(`  Real: sending message (“${title}”)`);
  const result = await withChrome(`Writing to the seller: ${title}`, () => sendApprovedMessage(page, target, text)).catch(
    (err) => ({ ok: false, note: `Error while sending – nothing confirmed (${err instanceof Error ? err.message : "unknown"}).`, conversationUrl: null }),
  );
  console.log(`  Real: ${result.ok ? "sent" : "not sent"} – ${result.note}`);
  await client.mutation(api.agent.markSent, {
    secret,
    negotiationId: id,
    ok: result.ok,
    note: result.note,
    conversationUrl: result.ok && result.conversationUrl && result.conversationUrl !== url ? result.conversationUrl : null,
  });
  if (!result.ok) throw new SendFailed();
}

/** Mode "real": the agent negotiates with real sellers until a deal – every message after your click. */
async function negotiateReal(task: Task, read: readonly (Candidate & { skip: string | null })[]) {
  const open = read.filter((l) => !l.skip && l.price !== null);
  const picks = pickForReading(open, task.budget, 3);
  const market = median(open.map((l) => l.price as number));
  const budget = task.budget ?? market;
  await say(
    picks.length
      ? `I'm now writing to ${picks.length} real sellers from your willhaben account, reading their answers in the willhaben chat and negotiating on my own until there's a deal. “Stop” at the top halts me immediately.`
      : "I couldn't find a suitable listing for real sellers right now – so I'm not writing to anyone.",
    task._id,
  );
  for (const p of picks) {
    void (async () => {
      const id = (await client.mutation(api.agent.startReal, {
        secret,
        taskId: task._id,
        adId: p.adId,
        title: p.title,
        url: p.url,
        askingPrice: p.price,
      })) as string | null;
      if (!id) return;
      try {
        await negotiateWithHuman({
          listing: { adId: p.adId, title: p.title, askingPrice: p.price as number },
          budget,
          marketPrice: market,
          buyerModel: textModel,
          hooks: {
            buyerSays: (text, offer) => sendToSeller(id, p.title, p.url, text, offer),
            nextReply: async () => {
              const until = Date.now() + REPLY_WAIT_MS;
              while (Date.now() < until) {
                await pause(REPLY_POLL_MS);
                const conv = (await client.query(api.agent.conversationOf, { secret, negotiationId: id })) as {
                  url: string | null;
                  lines: { role: "buyer" | "seller"; text: string }[];
                } | null;
                if (!conv) throw new Gone();
                // The chat of this listing if willhaben showed one after sending, else the inbox overview.
                const where = conv.url ?? INBOX_URL;
                const reply = await withChrome(`Reading the willhaben chat: ${p.title}`, () =>
                  readSellerReply(page, model, { url: where, title: p.title, known: conv.lines }),
                ).catch(() => null);
                if (reply) {
                  await client.mutation(api.agent.sellerSaid, { secret, negotiationId: id, text: reply.text, price: reply.price });
                  return reply;
                }
              }
              return null;
            },
            finish: async (o) => {
              // The last word (yes to the deal, or a polite goodbye) also goes out only after your click.
              const last = o.lines.at(-1);
              const conv = (await client.query(api.agent.conversationOf, { secret, negotiationId: id })) as {
                lines: { role: "buyer" | "seller"; text: string }[];
              } | null;
              if (!conv) return;
              const alreadySent = conv.lines.some((l) => l.role === "buyer" && l.text === last?.text);
              if (last?.role === "buyer" && !alreadySent && o.walkReason !== "No answer from the seller" && o.walkReason !== "Keine Antwort vom Verkäufer") {
                await sendToSeller(id, p.title, p.url, last.text, o.dealPrice);
              }
              const after = (await client.query(api.agent.conversationOf, { secret, negotiationId: id })) as {
                lines: { role: "buyer" | "seller"; text: string }[];
              } | null;
              await client.mutation(api.agent.finishNegotiation, {
                secret,
                negotiationId: id,
                status: o.status,
                dealPrice: o.dealPrice,
                walkReason: o.walkReason,
                lines: after?.lines ?? conv.lines,
              });
              if (o.status === "deal") await say(`Deal with the real seller of “${p.title}”: ${o.dealPrice} €. Now just arrange pickup or shipping – in the willhaben chat.`, task._id);
            },
            ask: (question) => askHost(id, `Real seller (“${p.title}”): ${question}`),
          },
        });
      } catch (err) {
        if (!(err instanceof Gone || err instanceof Discarded || err instanceof SendFailed)) {
          console.error(`  Real negotiation “${p.title}” aborted:`, err instanceof Error ? err.message : err);
        }
      }
    })();
  }
}

type Waiting = {
  _id: string;
  adId: string;
  title: string;
  sellerName: string;
  askingPrice: number | null;
  budget: number | null;
  market: number;
  leverage?: string[];
};
const playing = new Set<string>();

/** One person joined: negotiate with them, live on their phone and on the big screen. */
async function playWithHuman(n: Waiting) {
  if (!(await client.mutation(api.agent.claimHuman, { secret, negotiationId: n._id }).catch(() => false))) return;
  const asking = n.askingPrice ?? n.market;
  console.log(`  Live game: ${n.sellerName} is selling “${n.title}”`);
  try {
    const outcome = await negotiateWithHuman({
      listing: { adId: n.adId, title: n.title, askingPrice: asking, leverage: n.leverage ?? [] },
      lang: "en", // the live game is played by an international audience
      budget: n.budget ?? n.market, // without a budget, the market price is the limit
      marketPrice: n.market,
      buyerModel: textModel,
      hooks: {
        buyerSays: (text, lastOffer) =>
          client.mutation(api.agent.addLine, { secret, negotiationId: n._id, line: { role: "buyer", text }, lastOffer, awaiting: "seller" }),
        nextReply: async () => {
          const until = Date.now() + 150_000;
          while (Date.now() < until) {
            const r = await client.mutation(api.agent.takeReply, { secret, negotiationId: n._id });
            if (r === "gone") throw new Gone();
            if (r) return r;
            await new Promise((res) => setTimeout(res, 800));
          }
          return null;
        },
        finish: (o) =>
          client.mutation(api.agent.finishNegotiation, {
            secret,
            negotiationId: n._id,
            status: o.status,
            dealPrice: o.dealPrice,
            walkReason: o.walkReason,
            lines: o.lines,
          }),
        ask: (question) => askHost(n._id, `${n.sellerName} (“${n.title}”): ${question}`),
      },
    });
    console.log(`  Live game: ${n.sellerName} → ${outcome.status}${outcome.dealPrice ? ` ${outcome.dealPrice} €` : ""}`);
  } catch (err) {
    if (!(err instanceof Gone)) console.error(`  Live game with ${n.sellerName} aborted:`, err instanceof Error ? err.message : err);
  }
}

client.onUpdate(api.agent.waitingHumans, { secret }, (rows: Waiting[] | null) => {
  for (const n of rows ?? []) {
    if (playing.has(n._id)) continue;
    playing.add(n._id);
    void playWithHuman(n);
  }
});

let running = false;

async function run(raw: Task) {
  running = true;
  await chromeQueue; // a login or send step finishes first – one Chrome, one job at a time
  const started = Date.now();
  // The job works with the main item only; wishes stay wishes (a plus, never a filter).
  const task: Task = { ...raw, query: mainQuery(raw.query, raw.product) };
  caption = `Searching willhaben for “${task.query}”`;
  console.log(`Job: ${task.product} (search “${task.query}”${task.wishes?.length ? ` · wishes: ${task.wishes.join(", ")}` : ""})`);
  const stop = streamFrames(page, sendFrame);
  const unwatch = watchJob(task._id);
  try {
    await update(task._id, { status: "running", phase: "searching willhaben" });
    const hits = await search(task.query);
    stillThere();
    // Safety and sorting-out from the search data (rules by Grok Build, points in code).
    const ratings = new Map(rateHits(hits, task.query).map((r) => [r.adId, r]));
    const rated = hits.map((h) => {
      const r = ratings.get(h.adId);
      return { ...h, safety: r?.safety ?? 0, safetyLabel: r?.label ?? "riskant", reasons: r?.reasons ?? [], skip: r?.skip ?? null };
    });
    await client.mutation(api.agent.saveListings, { secret, taskId: task._id, hits: rated });
    const candidates = rated.filter((h) => !h.skip).length;
    caption = `${hits.length} listings found · ${candidates} qualify`;
    stillThere();
    await update(task._id, { phase: "looking at the results" });
    await scrollSlowly(page, 6);
    stillThere();
    if (hits.length === 0) {
      await update(task._id, { status: "done", phase: "" });
      await say(`I couldn't find anything for “${task.product}” on willhaben right now. Want to phrase it differently?`, task._id);
    } else {
      await say(
        `I found ${hits.length} listings for “${task.product}” – ${candidates} qualify, I sorted out ${hits.length - candidates} (accessories, defective, reserved …). Now I'm reading the best matches closely.`,
        task._id,
      );
      if (!(await alive(task._id))) throw new Gone();
      const read = await readClosely(task, rated);
      if (!(await alive(task._id))) throw new Gone();
      const mode = (await client.query(api.agent.mode, { secret }).catch(() => "ai")) as string;
      if (mode === "game") {
        await openGame(task, read); // stays open: people join over time
      } else if (mode === "real") {
        await negotiateReal(task, read); // runs on in the background: real sellers answer over time
        await update(task._id, { status: "done", phase: "" });
      } else {
        if (mode === "ai") await negotiate(task, read);
        await update(task._id, { status: "done", phase: "" });
      }
    }
    console.log(`  ${hits.length} hits in ${Math.round((Date.now() - started) / 1000)} s · ${browser.blocked()} requests blocked`);
  } catch (err) {
    if (err instanceof Gone || jobGone || !(await alive(task._id))) {
      console.log("  Job aborted – the dashboard was restarted.");
    } else {
      console.error("  Search failed:", err instanceof Error ? err.message : err);
      await update(task._id, { status: "failed", phase: "search failed" }).catch(() => {});
      await say("The willhaben search didn't work just now – I'll try again as soon as you write to me.", task._id).catch(() => {});
    }
  } finally {
    stop();
    unwatch();
    caption = ""; // no label on the picture while the agent is idle
    running = false;
  }
  const next = (await client.query(api.agent.nextTask, { secret }).catch(() => null)) as Task | null;
  if (next && !running) void run(next);
}

// The browser window follows the Chrome panel's shape; when idle, a fresh picture
// in the new shape is sent right away so the panel never shows a stretched one.
let viewport: Size = DEFAULT_VIEWPORT;
let idleFrameTimer: ReturnType<typeof setTimeout> | undefined;
client.onUpdate(api.dashboard.chromeSize, {}, async (panel: Size | null) => {
  if (!panel) return;
  const next = viewportFor(panel);
  if (sameSize(next, viewport)) return;
  viewport = next;
  await page.setViewportSize(next).catch(() => {});
  clearTimeout(idleFrameTimer);
  idleFrameTimer = setTimeout(async () => {
    if (running || loggingIn || !page.url().includes("willhaben.at") || page.url().includes("/iad/myprofile")) return; // never the profile page
    try {
      await sendFrame(await captureFrame(page), page.url());
    } catch {
      // the next resize or job brings a new picture
    }
  }, 500);
});

client.onUpdate(api.agent.nextTask, { secret }, (task: Task | null) => {
  if (task && !running) void run(task);
});

// ---- willhaben login: a real Chrome window on this PC, you log in there yourself ----
const MY_PROFILE = "https://www.willhaben.at/iad/myprofile";
let loggingIn = false;

/** Logged in = willhaben shows your profile page instead of its login (checked twice). */
async function loggedIn(p: typeof page): Promise<boolean> {
  try {
    const u = new URL(p.url());
    if (u.hostname !== "www.willhaben.at" || !u.pathname.startsWith("/iad/myprofile")) return false;
    return !(await visibleLogin(p));
  } catch {
    return false;
  }
}

async function checkLogin() {
  if (running || loggingIn) return;
  await withChrome("", async () => {
    await page.goto(MY_PROFILE, { waitUntil: "domcontentloaded" }).catch(() => {});
    await pause(2_500);
    const ok = (await loggedIn(page)) && (await pause(1_500), await loggedIn(page));
    await page.goto("about:blank").catch(() => {}); // the profile page does not stay open
    await client.mutation(api.agent.setLogin, { secret, state: ok ? "ok" : "no" }).catch(() => {});
    console.log(`willhaben: ${ok ? "logged in" : "not logged in"}`);
  }, false);
}

async function loginWindow() {
  if (loggingIn) return;
  loggingIn = true;
  while (running) await pause(2_000); // never in the middle of a search
  let ok = false;
  await withChrome("", async () => {
    await browser.context.close().catch(() => {});
    const win = await openBrowser({ profileDir: PROFILE, visible: true, unlocked: true });
    await client.mutation(api.agent.setLogin, { secret, state: "open" }).catch(() => {});
    console.log("willhaben: login window open (maybe in the taskbar) – please log in there yourself, you have 10 minutes");
    await win.page.goto(MY_PROFILE, { waitUntil: "domcontentloaded" }).catch(() => {});
    await win.page.bringToFront().catch(() => {});
    const until = Date.now() + 10 * 60_000;
    let hits = 0;
    while (Date.now() < until) {
      const pages = win.context.pages().filter((p) => !p.isClosed());
      if (pages.length === 0) break; // you closed the window
      let seen = false;
      for (const p of pages) if (await loggedIn(p)) seen = true;
      hits = seen ? hits + 1 : 0;
      if (hits >= 2) break;
      await pause(2_000);
    }
    await pause(1_500); // let the login cookies settle
    // willhaben may keep the login only for this browser session: carry the cookies over to the
    // background Chrome (in memory only – they are never printed or sent anywhere).
    const cookies = await win.context.cookies().catch(() => []);
    await win.context.close().catch(() => {});
    browser = await openBrowser({ profileDir: PROFILE, visible });
    page = browser.page;
    if (cookies.length) await browser.context.addCookies(cookies).catch(() => {});
    await page.setViewportSize(viewport).catch(() => {});
    // The real test: does willhaben show your profile in the background Chrome too?
    await page.goto(MY_PROFILE, { waitUntil: "domcontentloaded" }).catch(() => {});
    await pause(2_500);
    ok = (await loggedIn(page)) && (await pause(1_500), await loggedIn(page));
    await page.goto("about:blank").catch(() => {}); // the profile page does not stay open
  }, false);
  loggingIn = false;
  await client.mutation(api.agent.setLogin, { secret, state: ok ? "ok" : "failed" }).catch(() => {});
  console.log(`willhaben: ${ok ? "logged in ✓" : "login not detected"}`);
}

client.onUpdate(api.agent.loginRequest, { secret }, (state: string | null) => {
  if (state === "requested") void loginWindow();
});
void checkLogin();

console.log(`Agent connected to ${convexUrl}`);
console.log(`Chrome runs ${visible ? "visibly" : "in the background"} · read only, willhaben only · Ctrl+C quits`);

process.on("SIGINT", async () => {
  await client.close();
  await browser.context.close().catch(() => {});
  process.exit(0);
});
