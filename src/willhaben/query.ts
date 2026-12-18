// The willhaben search looks for the main item only. Wishes ("gern mit Controller"),
// accessories, prices and filler words never go into the search words – otherwise
// "PS5 mit Controller" finds controllers instead of consoles.

const DROP = new Set([
  "gebraucht", "gebrauchte", "gebrauchten", "gebrauchter", "neu", "neue", "neuer", "neues", "neuwertig",
  "günstig", "günstige", "billig", "billige", "mit", "ohne", "gern", "gerne", "inkl", "inkl.", "inklusive",
  "plus", "und", "oder", "für", "fuer", "bis", "maximal", "max", "max.", "höchstens", "hoechstens", "ca", "ca.",
  "euro", "eur", "€", "konsole", "konsolen", "console", "controller", "controllern", "spiel", "spiele", "spielen",
  "game", "games", "zubehör", "zubehoer", "ovp", "bitte", "ein", "eine", "einen", "einer", "der", "die", "das",
  "suche", "brauche", "will", "möchte", "moechte",
]);
const BRANDS = new Set(["sony", "microsoft", "nintendo", "apple", "samsung", "xiaomi", "huawei", "lg"]);

const tokens = (text: string) =>
  text
    .toLowerCase()
    .replace(/[-_/,;:+()!?]/g, " ")
    .split(/\s+/)
    .filter((t) => t && !/^\d+([.,]\d+)?€?$/.test(t) && !DROP.has(t));

/** The main item in its plain form, at most three words (e.g. "ps5", "ps5 slim"). */
export function mainQuery(query: string, product = ""): string {
  const words = tokens(query);
  const fallback = tokens(product);
  return (words.length ? words : fallback).slice(0, 3).join(" ") || query.trim().toLowerCase();
}

/** The most general search word for the same item ("ps5 slim" -> "ps5"), to find more listings. */
export function generalQuery(main: string): string {
  const words = main.split(/\s+/).filter(Boolean);
  return words.find((w) => !BRANDS.has(w)) ?? words[0] ?? main;
}
