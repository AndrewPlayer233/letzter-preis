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
    viewport: { width: 1280, height: 860 },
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
 * The part of the page worth showing: willhaben keeps its content in a column on the left
 * (970 px) and leaves the right side empty for ads, so the picture is cut to that column.
 */
export async function contentClip(page: Page): Promise<Clip | undefined> {
  const viewport = page.viewportSize();
  if (!viewport) return undefined;
  const box = await page
    .evaluate(() => {
      const el = document.querySelector("#skip-to-content");
      const r = el?.getBoundingClientRect();
      return r && r.width > 300 ? { x: r.left, width: r.width } : null;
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
