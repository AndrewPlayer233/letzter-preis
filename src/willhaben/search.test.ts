import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isRelevant, nextDataFromHtml, parseSearch, searchUrl } from "./search.ts";

// Made-up listings in the shape of willhaben's search page (no real ads).
function page(items: unknown[]) {
  const data = { props: { pageProps: { searchResult: { rowsFound: items.length, advertSummaryList: { advertSummary: items } } } } };
  return `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></body></html>`;
}
const ad = (id: string, attrs: Record<string, string>, image?: string) => ({
  id,
  description: attrs.HEADING,
  attributes: { attribute: Object.entries(attrs).map(([name, value]) => ({ name, values: [value] })) },
  advertImageList: image ? { advertImage: [{ thumbnailImageUrl: image, mainImageUrl: image + "?big" }] } : undefined,
});

describe("willhaben search", () => {
  it("builds the search address", () => {
    assert.equal(searchUrl(" PS5 slim "), "https://www.willhaben.at/iad/kaufen-und-verkaufen/marktplatz?keyword=PS5+slim&rows=30");
  });

  it("reads the hits a buyer needs", () => {
    const html = page([
      ad("101", {
        HEADING: "PS5 Disc mit 2 Controllern",
        PRICE: "420",
        LOCATION: "Wien, 10. Bezirk, Favoriten",
        POSTCODE: "1100",
        COORDINATES: "48.17,16.37",
        SEO_URL: "kaufen-und-verkaufen/d/ps5-disc-101/",
        ISPRIVATE: "1",
        p2penabled: "true",
        fnmmocount: "4",
        ORGNAME: "Some Shop",
        PUBLISHED_String: "2026-12-18T10:00:00Z",
      }, "https://cache.willhaben.at/mmo/1/101_thumb.jpg"),
    ]);
    const [hit] = parseSearch(nextDataFromHtml(html));
    assert.deepEqual(hit, {
      adId: "101",
      title: "PS5 Disc mit 2 Controllern",
      price: 420,
      location: "Wien, 10. Bezirk, Favoriten",
      postcode: "1100",
      lat: 48.17,
      lng: 16.37,
      url: "https://www.willhaben.at/iad/kaufen-und-verkaufen/d/ps5-disc-101/",
      imageUrl: "https://cache.willhaben.at/mmo/1/101_thumb.jpg",
      isPrivate: true,
      paylivery: true,
      photoCount: 4,
      publishedAt: "2026-12-18T10:00:00Z",
    });
    assert.equal(JSON.stringify(hit).includes("Some Shop"), false);
  });

  it("copes with missing price, coordinates and images", () => {
    const [hit] = parseSearch(nextDataFromHtml(page([ad("7", { HEADING: "PS5 zu verschenken", SEO_URL: "d/x-7/", STATE: "Tirol" })])));
    assert.equal(hit.price, null);
    assert.equal(hit.lat, null);
    assert.equal(hit.imageUrl, null);
    assert.equal(hit.location, "Tirol");
    assert.equal(hit.paylivery, false);
    assert.equal(hit.photoCount, 0);
  });

  it("skips broken entries and fails loudly without data", () => {
    assert.deepEqual(parseSearch(nextDataFromHtml(page([{ id: "1" }]))), []);
    assert.throws(() => nextDataFromHtml("<html></html>"), /__NEXT_DATA__/);
  });
});

describe("relevance", () => {
  it("keeps hits that name the product, also in other spellings", () => {
    assert.equal(isRelevant("Sony PlayStation 5 Digital Edition", "ps5"), true);
    assert.equal(isRelevant("PS5 slim mit Laufwerk", "PS5 slim"), true);
    assert.equal(isRelevant("Ps5 Controller AKTION", "ps5"), true);
  });

  it("drops ads that have nothing to do with the search", () => {
    assert.equal(isRelevant("Vertikutierer Benzin Mr. GARDENER", "ps5"), false);
    assert.equal(isRelevant("PS5 Disc Edition", "ps5 slim"), false);
  });
});

describe("duplicates", () => {
  it("lists a promoted ad only once, even when willhaben shows it twice", () => {
    const attrs = { HEADING: "PS5 Slim Digital NEU", PRICE: "799", LOCATION: "Wien", SEO_URL: "d/ps5-9/" };
    const hits = parseSearch(nextDataFromHtml(page([ad("9", attrs), ad("9", attrs), ad("10", { ...attrs, SEO_URL: "d/ps5-10/" })])));
    assert.deepEqual(hits.map((h) => h.adId), ["9"]);
  });
});
