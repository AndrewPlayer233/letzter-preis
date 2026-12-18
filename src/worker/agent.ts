// The local agent: waits for jobs from the dashboard chat, searches willhaben
// in its own background Chrome and streams what it sees to the Chrome panel.
//   npm run agent              (Chrome hidden)
//   npm run agent -- --sichtbar (Chrome window visible, e.g. to accept cookies once)
import { ConvexClient } from "convex/browser";
import { anyApi } from "convex/server";
import { captureFrame, openBrowser, scrollSlowly, streamFrames } from "../browser/chrome.ts";
import { DEFAULT_VIEWPORT, sameSize, viewportFor, type Size } from "../browser/viewport.ts";
import { rateHits } from "../rating.ts";
import { isRelevant, nextDataFromHtml, parseSearch, searchUrl, type SearchHit } from "../willhaben/search.ts";

try {
  process.loadEnvFile(".env");
} catch {
  // no .env – fall back to the environment
}
const convexUrl = process.env.CONVEX_URL;
const secret = process.env.AGENT_SECRET;
if (!convexUrl || !secret) {
  console.error("CONVEX_URL und AGENT_SECRET fehlen in .env");
  process.exit(1);
}

type Task = { _id: string; product: string; query: string; budget?: number };

const api = anyApi;
const client = new ConvexClient(convexUrl);
const visible = process.argv.includes("--sichtbar");
const browser = await openBrowser({ profileDir: ".browser-profile", visible });
const { page } = browser;

let caption = "";
const sendFrame = (image: string, url: string) => client.mutation(api.agent.frame, { secret, image, url, caption });
const update = (taskId: string, fields: { status?: string; phase?: string }) =>
  client.mutation(api.agent.update, { secret, taskId, ...fields });
const say = (text: string) => client.mutation(api.agent.say, { secret, text });

async function search(task: Task): Promise<SearchHit[]> {
  await page.goto(searchUrl(task.query), { waitUntil: "domcontentloaded", timeout: 25_000 });
  await page.waitForTimeout(1_000);
  try {
    return parseSearch(nextDataFromHtml(await page.content()));
  } catch {
    // The page did not carry the data – read the same address once directly.
    const res = await fetch(searchUrl(task.query), { signal: AbortSignal.timeout(10_000) });
    return parseSearch(nextDataFromHtml(await res.text()));
  }
}

let running = false;

async function run(task: Task) {
  running = true;
  const started = Date.now();
  caption = `Sucht auf willhaben nach „${task.query}“`;
  console.log(`Auftrag: ${task.product} (Suche „${task.query}“)`);
  const stop = streamFrames(page, sendFrame);
  try {
    await update(task._id, { status: "running", phase: "sucht auf willhaben" });
    const hits = (await search(task)).filter((h) => isRelevant(h.title, task.query));
    // Safety and sorting-out from the search data (rules by Grok Build, points in code).
    const ratings = new Map(rateHits(hits, task.query).map((r) => [r.adId, r]));
    const rated = hits.map((h) => {
      const r = ratings.get(h.adId);
      return { ...h, safety: r?.safety ?? 0, safetyLabel: r?.label ?? "riskant", reasons: r?.reasons ?? [], skip: r?.skip ?? null };
    });
    await client.mutation(api.agent.saveListings, { secret, taskId: task._id, hits: rated });
    const candidates = rated.filter((h) => !h.skip).length;
    caption = `${hits.length} Inserate gefunden · ${candidates} kommen in Frage`;
    await update(task._id, { phase: "sieht sich die Treffer an" });
    await scrollSlowly(page, 10);
    await update(task._id, { status: "done", phase: "" });
    await say(
      hits.length
        ? `Ich habe ${hits.length} Inserate zu „${task.product}“ auf willhaben gefunden – ${candidates} kommen in Frage, ${hits.length - candidates} habe ich aussortiert (Zubehör, defekt, reserviert …). Die Rangliste zeigt sie nach Preis oder Sicherheit.`
        : `Zu „${task.product}“ habe ich auf willhaben gerade nichts gefunden. Magst du es anders formulieren?`,
    );
    console.log(`  ${hits.length} Treffer in ${Math.round((Date.now() - started) / 1000)} s · ${browser.blocked()} Anfragen blockiert`);
  } catch (err) {
    console.error("  Suche fehlgeschlagen:", err instanceof Error ? err.message : err);
    await update(task._id, { status: "failed", phase: "Suche fehlgeschlagen" }).catch(() => {});
    await say("Die Suche auf willhaben hat gerade nicht geklappt – ich versuche es gleich nochmal, wenn du mir schreibst.").catch(() => {});
  } finally {
    stop();
    caption = ""; // no label on the picture while the agent is idle
    running = false;
  }
  const next = (await client.query(api.agent.nextTask, { secret })) as Task | null;
  if (next) void run(next);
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
    if (running || !page.url().includes("willhaben.at")) return;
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

console.log(`Agent verbunden mit ${convexUrl}`);
console.log(`Chrome läuft ${visible ? "sichtbar" : "im Hintergrund"} · nur Lesen, nur willhaben · Strg+C beendet`);

process.on("SIGINT", async () => {
  await client.close();
  await browser.context.close().catch(() => {});
  process.exit(0);
});
