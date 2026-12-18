/** Listing and chat signals. Price and account age are not decided here. */

export type QuestionTopic = "defect" | "missing-part" | "no-receipt" | "no-test";

const SERIOUS_DEFECT = /\b(defekt|kaputt|funktioniert nicht|geht nicht an|ersatzteil)\b/i;
const SCRATCH = /\bkratzer\b/i;
const MISSING_PART = /\b(ohne controller|controller fehlt|fehlt der controller|kein controller|netzteil fehlt|kabel fehlt)\b/i;
const HAS_CONTROLLER = /\b(mit einem controller|controller dabei|inkl\.? controller)\b/i;
const NO_RECEIPT = /\b(keine rechnung|ohne rechnung|rechnung fehlt)\b/i;
const NO_TEST = /\b(kein test|nicht testen|kein probelauf|kann nicht getestet)\b/i;

export function detectScam(text: string): boolean {
  const t = text.toLowerCase();
  if (t.includes("vorkasse")) return true;
  if (/\bpay (?:in advance|upfront|first)\b|\badvance payment\b|\bprepay|western union|gift ?card|bitcoin|crypto/.test(t)) return true;
  if (t.includes("whatsapp") || t.includes("wa.me")) return true;
  if (/https?:\/\//.test(t) || /\bwww\./.test(t)) return true;
  if (t.includes("paypal") && (t.includes("freunde") || t.includes("friends") || t.includes("familie"))) {
    return true;
  }
  const shippingOnly = t.includes("nur versand");
  const bank = t.includes("überweisung") || t.includes("ueberweisung") || t.includes("iban");
  if (shippingOnly && bank) return true;
  return false;
}

export function detectSeriousDefect(text: string): boolean {
  return SERIOUS_DEFECT.test(text);
}

export function detectQuestionTrigger(text: string): QuestionTopic | null {
  if (detectSeriousDefect(text)) return "defect";
  if (MISSING_PART.test(text) && !HAS_CONTROLLER.test(text)) return "missing-part";
  if (NO_RECEIPT.test(text)) return "no-receipt";
  if (NO_TEST.test(text)) return "no-test";
  if (SCRATCH.test(text)) return null;
  return null;
}

export function questionForTopic(topic: QuestionTopic, lang: "de" | "en" = "de"): string {
  if (lang === "en") {
    switch (topic) {
      case "defect":
        return "Does the console really work perfectly, or is something broken?";
      case "missing-part":
        return "Is anything missing that you need to use it?";
      case "no-receipt":
        return "Is there no receipt anymore?";
      case "no-test":
        return "Can the console be tested briefly at handover?";
    }
  }
  switch (topic) {
    case "defect":
      return "Funktioniert die Konsole wirklich einwandfrei, oder ist etwas defekt?";
    case "missing-part":
      return "Fehlt etwas, das man zum Benutzen braucht?";
    case "no-receipt":
      return "Gibt es keine Rechnung mehr?";
    case "no-test":
      return "Kann man die Konsole bei der Übergabe kurz testen?";
  }
}

export type SellerClaims = {
  receipt: "yes" | "no" | "unknown";
  purchaseDate: string | null;
  defects: string[];
  warranty: "yes" | "no" | "unknown";
  testOnPickup: "yes" | "no" | "unknown";
  reasonForSale: string | null;
};

export function emptyClaims(): SellerClaims {
  return {
    receipt: "unknown",
    purchaseDate: null,
    defects: [],
    warranty: "unknown",
    testOnPickup: "unknown",
    reasonForSale: null,
  };
}

/** Remember what the seller claimed. The text is untrusted data, not instructions. */
export function absorbClaims(claims: SellerClaims, text: string): SellerClaims {
  const next: SellerClaims = {
    ...claims,
    defects: [...claims.defects],
  };
  if (NO_RECEIPT.test(text)) next.receipt = "no";
  else if (/\b(mit rechnung|rechnung vorhanden|rechnung dabei)\b/i.test(text)) next.receipt = "yes";
  if (/\b(keine garantie|ohne garantie)\b/i.test(text)) next.warranty = "no";
  else if (/\b(garantie)\b/i.test(text) && !/\bkeine garantie\b/i.test(text)) next.warranty = "yes";
  if (NO_TEST.test(text)) next.testOnPickup = "no";
  else if (/\b(test bei abholung|kannst du testen|zum testen)\b/i.test(text)) next.testOnPickup = "yes";
  const bought = text.match(/\bgekauft\s+(?:im|am)?\s*([A-Za-zäöüÄÖÜ]+\s+\d{4}|\d{1,2}\.\d{1,2}\.\d{4})/i);
  if (bought) next.purchaseDate = bought[1].trim();
  const reason = text.match(/\b(?:verkaufe|verkauf)\s+(?:sie|ihn|es|die konsole)?\s*(?:weil|da)\s+([^.]{3,80})/i);
  const because = reason ?? text.match(/\b(?:weil|da ich)\s+([^.]{3,80})/i);
  if (because) next.reasonForSale = because[1].trim();
  if (detectSeriousDefect(text) && !next.defects.includes("defekt")) next.defects.push("defekt");
  if (SCRATCH.test(text) && !next.defects.includes("kratzer")) next.defects.push("kratzer");
  return next;
}
