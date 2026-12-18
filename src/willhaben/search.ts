// Reads willhaben.at search results from the page's __NEXT_DATA__ JSON.
// Keeps only what the buyer needs: no seller names, no contact data.

export type SearchHit = {
  adId: string;
  title: string;
  price: number | null;
  location: string;
  postcode: string | null;
  lat: number | null;
  lng: number | null;
  url: string;
  imageUrl: string | null;
  isPrivate: boolean;
  /** willhaben's PayLivery: paid through willhaben, with buyer protection. */
  paylivery: boolean;
  photoCount: number;
  publishedAt: string | null;
};

const BASE = "https://www.willhaben.at";

export function searchUrl(keyword: string, rows = 30): string {
  const params = new URLSearchParams({ keyword: keyword.trim(), rows: String(rows) });
  return `${BASE}/iad/kaufen-und-verkaufen/marktplatz?${params}`;
}

export function nextDataFromHtml(html: string): unknown {
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error("willhaben page has no __NEXT_DATA__");
  return JSON.parse(m[1]);
}

type Attribute = { name?: string; values?: string[] };
type Summary = {
  id?: string | number;
  description?: string;
  attributes?: { attribute?: Attribute[] };
  advertImageList?: { advertImage?: { mainImageUrl?: string; thumbnailImageUrl?: string }[] };
};

export function parseSearch(nextData: unknown): SearchHit[] {
  const items = (nextData as { props?: { pageProps?: { searchResult?: { advertSummaryList?: { advertSummary?: Summary[] } } } } })
    ?.props?.pageProps?.searchResult?.advertSummaryList?.advertSummary;
  if (!Array.isArray(items)) return [];
  const hits: SearchHit[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const attr = (name: string) => item.attributes?.attribute?.find((a) => a.name === name)?.values?.[0];
    const adId = String(item.id ?? attr("ADID") ?? "");
    const title = (attr("HEADING") ?? item.description ?? "").trim();
    const seo = attr("SEO_URL");
    if (!adId || !title || !seo) continue;
    const priceRaw = attr("PRICE");
    const price = priceRaw !== undefined && Number.isFinite(Number(priceRaw)) ? Math.round(Number(priceRaw)) : null;
    // willhaben shows promoted ads a second time – same ad, or the same text, price and place.
    const same = `${title.toLowerCase()}|${price}|${attr("LOCATION") ?? ""}`;
    if (seen.has(adId) || seen.has(same)) continue;
    seen.add(adId).add(same);
    const [lat, lng] = (attr("COORDINATES") ?? "").split(",").map((n) => Number(n));
    const image = item.advertImageList?.advertImage?.[0];
    hits.push({
      adId,
      title,
      price: price !== null && price > 0 ? price : null,
      location: attr("LOCATION") ?? attr("STATE") ?? "",
      postcode: attr("POSTCODE") ?? null,
      lat: Number.isFinite(lat) && Number.isFinite(lng) ? lat : null,
      lng: Number.isFinite(lat) && Number.isFinite(lng) ? lng : null,
      url: `${BASE}/iad/${seo.replace(/^\/+/, "")}`,
      imageUrl: image?.thumbnailImageUrl ?? image?.mainImageUrl ?? null,
      isPrivate: attr("ISPRIVATE") === "1",
      paylivery: attr("p2penabled") === "true",
      photoCount: Number(attr("fnmmocount") ?? (image ? 1 : 0)) || 0,
      publishedAt: attr("PUBLISHED_String") ?? null,
    });
  }
  return hits;
}

// Words that mean the same product on willhaben ("ps5" is often written "Playstation 5").
const SYNONYMS: Record<string, string[]> = {
  ps5: ["ps5", "playstation 5", "playstation5", "ps 5"],
  ps4: ["ps4", "playstation 4", "playstation4", "ps 4"],
  playstation: ["playstation", "ps"],
};

const normalizeTitle = (s: string) => s.toLowerCase().replace(/[-_/]+/g, " ").replace(/\s+/g, " ");

/** Drops hits whose title has nothing to do with the search words (ads from other categories). */
export function isRelevant(title: string, keyword: string): boolean {
  const t = normalizeTitle(title);
  const words = normalizeTitle(keyword).split(" ").filter((w) => w.length > 1);
  if (words.length === 0) return true;
  return words.every((w) => (SYNONYMS[w] ?? [w]).some((alt) => t.includes(alt)));
}
