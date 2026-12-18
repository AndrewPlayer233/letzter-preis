// What a person typed back in the live game: a price in the text, or a plain yes.
// The phone has its own price field and an accept button, but people often just write
// "treffen wir uns bei 615" or "passt" – both must count.

/**
 * The seller's price in a free text, in cents – or null. Numbers glued to letters (PS5),
 * tiny numbers (1 TB) and years (2023) are not prices: a price lies between 30 % and
 * 150 % of the asking price. A number written with € or Euro wins over a bare one.
 */
export function priceInText(text: string, askingCents: number): number | null {
  const found: Array<{ cents: number; marked: boolean }> = [];
  for (const m of text.matchAll(/(?<![\p{L}\d.,])(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?(?![\p{L}\d])(\s*(?:€|euro|eur)\b|\s*€)?/giu)) {
    const euros = Number(m[1].replace(/\./g, "")) + (m[2] ? Number(m[2].padEnd(2, "0")) / 100 : 0);
    const cents = Math.round(euros * 100);
    const marked = Boolean(m[3]);
    const year = !marked && euros >= 1990 && euros <= 2039 && !m[2];
    if (year) continue;
    if (cents < askingCents * 0.3 || cents > askingCents * 1.5) continue;
    found.push({ cents: Math.floor(cents / 100) * 100, marked });
  }
  const marked = found.filter((f) => f.marked);
  return (marked.at(-1) ?? found.at(-1))?.cents ?? null;
}

const YES = /\b(passt|deal|einverstanden|abgemacht|gekauft|geht klar|alles klar|machen wir so|angenommen|nehme (?:ich|dein angebot an|das angebot an)|agreed|accepted|i accept|sounds good|it's a deal|works for me)\b/i;
const NO = /\b(nicht|kein|keinen|nein|nö|zu wenig|zu niedrig|niemals|nie|aber|überleg\w*|no|not|don'?t|won'?t|too low|never|but|think|maybe|already|sorry|leider|bereits|schon verkauft)\b/i;

/** A plain yes ("Passt!", "Deal", "ok") – never when it says no, or "ok, aber …". */
export function acceptsInText(text: string): boolean {
  const t = text.trim();
  if (NO.test(t)) return false;
  if (/^(ok(?:ay)?|jo|ja|gut|yes|yep|fine|sold|verkauft)[\s!.🙂👍]*$/iu.test(t)) return true;
  return YES.test(t);
}
