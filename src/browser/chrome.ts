// The agent's own Chrome: separate profile, read-only network, willhaben only.
import { chromium, type BrowserContext, type Page } from "playwright-core";

const READ_ONLY = new Set(["GET", "HEAD", "OPTIONS"]);

export function isAllowedHost(host: string): boolean {
  return host === "willhaben.at" || host.endsWith(".willhaben.at");
}

/** True if the agent's browser may make this request. Nothing is ever posted. */
export function mayRequest(method: string, url: string): boolean {
  if (url.startsWith("data:") || url.startsWith("blob:")) return true;
  if (!READ_ONLY.has(method.toUpperCase())) return false;
  try {
    return isAllowedHost(new URL(url).hostname);
  } catch {
    return false;
  }
}

export type AgentBrowser = { context: BrowserContext; page: Page; blocked: () => number };

export async function openBrowser(opts: { profileDir: string; visible: boolean }): Promise<AgentBrowser> {
  const context = await chromium.launchPersistentContext(opts.profileDir, {
    channel: "chrome",
    headless: !opts.visible,
    viewport: { width: 1280, height: 1200 }, // tall, so the picture fills tall panels too
    locale: "de-AT",
  });
  let blocked = 0;
  await context.route("**/*", (route) => {
    const req = route.request();
    if (mayRequest(req.method(), req.url())) return route.continue();
    blocked++;
    return route.abort();
  });
  const page = context.pages()[0] ?? (await context.newPage());
  return { context, page, blocked: () => blocked };
}

type Clip = { x: number; y: number; width: number; height: number };

/**
 * The part of the page worth showing. willhaben puts its hits in a column of about 670 px,
 * with an often empty filter column on the left and ad space on the right – the picture
 * is cut to the hit column (or to the whole content column on pages without one).
 */
export async function contentClip(page: Page): Promise<Clip | undefined> {
  const viewport = page.viewportSize();
  if (!viewport) return undefined;
  const box = await page
    .evaluate(() => {
      const root = document.querySelector("#skip-to-content");
      if (!root) return null;
      for (const el of Array.from(root.querySelectorAll("div"))) {
        const r = el.getBoundingClientRect();
        if (r.width >= 500 && r.width <= 800 && r.left >= 150 && r.height > 800) return { x: r.left, width: r.width };
      }
      const r = root.getBoundingClientRect();
      return r.width > 300 ? { x: r.left, width: r.width } : null;
    })
    .catch(() => null);
  const x = Math.max(0, Math.round(box?.x ?? 0));
  const width = Math.min(viewport.width - x, Math.round(box?.width ?? 970));
  return { x, y: 0, width, height: viewport.height };
}

/** Sends a JPEG of the page every interval until stopped. */
export function streamFrames(page: Page, onFrame: (dataUrl: string, url: string) => Promise<void>, everyMs = 1500) {
  let busy = false;
  let stopped = false;
  const tick = async () => {
    if (busy || stopped || page.isClosed()) return;
    busy = true;
    try {
      const clip = page.url().includes("willhaben.at") ? await contentClip(page) : undefined;
      const jpeg = await page.screenshot({ type: "jpeg", quality: 50, clip });
      await onFrame(`data:image/jpeg;base64,${jpeg.toString("base64")}`, page.url());
    } catch {
      // a frame can fail while the page navigates; the next one will come
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(tick, everyMs);
  void tick();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

export async function scrollSlowly(page: Page, steps = 12, pixels = 320, pauseMs = 900) {
  for (let i = 0; i < steps && !page.isClosed(); i++) {
    await page.mouse.wheel(0, pixels);
    await page.waitForTimeout(pauseMs);
  }
}
