// Real mode: sends ONE message the presenter approved, to one real willhaben listing.
// Careful by design: no login is ever typed by the agent (you log in yourself in the
// agent's Chrome), nothing is sent unless the message box is found and filled with
// exactly the approved text, and "sent" is reported only when willhaben confirms it.
import type { Page, Response } from "playwright-core";
import { sendWindow } from "./chrome.ts";

export type SendResult = { ok: boolean; note: string; conversationUrl?: string | null };

const OPEN_FORM = /anfrage senden|nachricht schreiben|verkäufer kontaktieren|kontakt/i;
const SEND = /^(nachricht senden|senden|anfrage senden|abschicken)$/i;
const DONE = /nachricht (wurde )?(erfolgreich )?(gesendet|verschickt)|anfrage (wurde )?gesendet|vielen dank für (deine|ihre) (nachricht|anfrage)/i;

export async function visibleLogin(page: Page): Promise<boolean> {
  const login = page.getByRole("button", { name: /^einloggen$/i }).or(page.getByRole("link", { name: /^einloggen$/i }));
  return (await login.count()) > 0 && (await login.first().isVisible().catch(() => false));
}

async function messageBox(page: Page) {
  const box = page.locator('textarea[name*="message" i], textarea[id*="message" i], [data-testid*="contact" i] textarea, form textarea');
  return (await box.count()) > 0 ? box.first() : null;
}

export async function sendApprovedMessage(page: Page, url: string, text: string): Promise<SendResult> {
  if (!/^https:\/\/www\.willhaben\.at\//.test(url)) return { ok: false, note: "Keine willhaben-Adresse." };
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25_000 });
  await page.waitForTimeout(1_500);

  if (await visibleLogin(page)) {
    return { ok: false, note: "Nicht bei willhaben eingeloggt. Starte den Agenten mit --sichtbar und logge dich dort selbst ein." };
  }

  let box = await messageBox(page);
  if (!box) {
    // The form may sit behind a button ("Anfrage senden"); opening it sends nothing.
    const opener = page.getByRole("button", { name: OPEN_FORM }).first();
    if ((await opener.count()) > 0) {
      await opener.click().catch(() => {});
      await page.waitForTimeout(1_200);
    }
    box = await messageBox(page);
  }
  if (!box) return { ok: false, note: "Kein Nachrichtenfeld gefunden – nichts gesendet." };

  await box.fill(text);
  if ((await box.inputValue()) !== text) return { ok: false, note: "Der Text ließ sich nicht sicher eintragen – nichts gesendet." };

  const button = page.getByRole("button", { name: SEND }).first();
  if ((await button.count()) === 0) return { ok: false, note: "Kein Senden-Knopf gefunden – nichts gesendet (der Text steht im Feld)." };

  // Open the lock for this one click only, and close it again whatever happens.
  let posted: Response | null = null;
  const onResponse = (r: Response) => {
    if (r.request().method() === "POST" && /willhaben\.at/.test(r.url())) posted = r;
  };
  page.on("response", onResponse);
  sendWindow.open = true;
  try {
    await button.click();
    await page.waitForTimeout(3_000);
  } finally {
    sendWindow.open = false;
    page.off("response", onResponse);
  }

  const confirmed = DONE.test(await page.locator("body").innerText().catch(() => ""));
  const accepted = posted !== null && (posted as Response).ok();
  if (confirmed || accepted) {
    // After sending, willhaben usually shows the chat – later answers are read there.
    return { ok: true, note: confirmed ? "willhaben hat das Senden bestätigt." : "willhaben hat die Nachricht angenommen.", conversationUrl: page.url() };
  }
  if (await visibleLogin(page)) return { ok: false, note: "willhaben will einen Login – nichts gesendet. Bitte selbst einloggen." };
  return { ok: false, note: "Keine Bestätigung von willhaben – bitte im Agenten-Chrome nachsehen." };
}
