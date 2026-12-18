// The agent's own Chrome: separate profile, read-only network, willhaben only.
import { chromium, type BrowserContext, type Page } from "playwright-core";
import { DEFAULT_VIEWPORT } from "./viewport.ts";

const READ_ONLY = new Set(["GET", "HEAD", "OPTIONS"]);

export function isAllowedHost(host: string): boolean {
  return host === "willhaben.at" || host.endsWith(".willhaben.at");
}

/**
 * Real mode only: opened for the few seconds it takes to send ONE message the presenter
 * approved in the dashboard, then closed again. Closed by default.
 */
export const sendWindow = { open: false };

/** True if the agent's browser may make this request. Nothing is posted unless one approved message is being sent. */
export function mayRequest(method: string, url: string): boolean {
  if (url.startsWith("data:") || url.startsWith("blob:")) return true;
  if (!READ_ONLY.has(method.toUpperCase()) && !sendWindow.open) return false;
  try {
    return isAllowedHost(new URL(url).hostname);
  } catch {
    return false;
  }
}

export type AgentBrowser = { context: BrowserContext; page: Page; blocked: () => number };

/**
 * `unlocked` is only for the login window: you type your willhaben login there yourself,
 * so its requests are not limited – the agent itself never types into it.
 */
export async function openBrowser(opts: { profileDir: string; visible: boolean; unlocked?: boolean }): Promise<AgentBrowser> {
  const context = await chromium.launchPersistentContext(opts.profileDir, {
    channel: "chrome",
    headless: !opts.visible,
    viewport: DEFAULT_VIEWPORT, // changed to the Chrome panel's shape as soon as the dashboard reports it
    locale: "de-AT",
  });
  let blocked = 0;
  if (!opts.unlocked) await context.route("**/*", (route) => {
    const req = route.request();
    if (mayRequest(req.method(), req.url())) return route.continue();
    blocked++;
    return route.abort();
  });
  const page = context.pages()[0] ?? (await context.newPage());
  return { context, page, blocked: () => blocked };
}

/** One JPEG of what the agent's browser shows right now, as a data URL. */
export async function captureFrame(page: Page): Promise<string> {
  const jpeg = await page.screenshot({ type: "jpeg", quality: 55 });
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

/** Sends a JPEG of the page every interval until stopped. */
export function streamFrames(page: Page, onFrame: (dataUrl: string, url: string) => Promise<void>, everyMs = 1500) {
  let busy = false;
  let stopped = false;
  const tick = async () => {
    if (busy || stopped || page.isClosed()) return;
    busy = true;
    try {
      await onFrame(await captureFrame(page), page.url());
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
