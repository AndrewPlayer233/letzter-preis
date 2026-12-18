import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detailUrlFor, parseDetail } from "./detail.ts";

// A made-up detail page in willhaben's shape (no real ad, no real person).
const page = (over: Record<string, unknown> = {}) => ({
  props: {
    pageProps: {
      advertDetails: {
        id: 4242,
        description: "PS5 Disc Edition mit 2 Controllern",
        advertStatus: { id: "active", description: "aktiv", statusId: 50 },
        attributes: {
          attribute: [
            { name: "DESCRIPTION", values: ["Verkaufe meine PS5.<br/>Funktioniert einwandfrei &amp; mit Rechnung.<br/>Tel 0664 1234567, mail max@example.com, mehr auf https://example.com"] },
            { name: "ISPRIVATE", values: ["1"] },
          ],
        },
        advertImageList: { advertImage: [{}, {}, {}] },
        sellerProfileUserData: { name: "Max Muster", street: "Musterweg 1", registerDate: "2019-03-02T00:00:00+0100", activeAdCount: 4, private: true },
        advertContactDetails: { contactDetail: [{ id: "phone", value: "0664 1234567" }] },
        advertisingParameters: { payliveryEnabled: "true" },
        ...over,
      },
    },
  },
});

describe("willhaben detail page", () => {
  it("reads what a careful buyer needs", () => {
    const d = parseDetail(page());
    assert.equal(d.adId, "4242");
    assert.equal(d.memberSince, "2019-03-02");
    assert.equal(d.activeAds, 4);
    assert.equal(d.isPrivate, true);
    assert.equal(d.paylivery, true);
    assert.equal(d.photoCount, 3);
    assert.equal(d.reserved, false);
    assert.match(d.description, /Funktioniert einwandfrei & mit Rechnung\./);
  });

  it("never keeps names, addresses or contact data", () => {
    const blob = JSON.stringify(parseDetail(page()));
    for (const secret of ["Max Muster", "Musterweg", "0664", "max@example.com", "https://example.com"]) {
      assert.equal(blob.includes(secret), false, secret);
    }
  });

  it("sees a reserved listing", () => {
    assert.equal(parseDetail(page({ advertStatus: { id: "reserved", description: "reserviert" } })).reserved, true);
  });

  it("copes with missing seller data", () => {
    const d = parseDetail(page({ sellerProfileUserData: undefined }));
    assert.equal(d.memberSince, null);
    assert.equal(d.activeAds, null);
  });

  it("keeps long descriptions short", () => {
    const long = "Sehr gut erhalten. ".repeat(200);
    const d = parseDetail(page({ attributes: { attribute: [{ name: "DESCRIPTION", values: [long] }] } }));
    assert.ok(d.description.length <= 1500);
  });

  it("only opens willhaben addresses", () => {
    assert.equal(detailUrlFor("https://www.willhaben.at/iad/kaufen-und-verkaufen/d/ps5-1/"), "https://www.willhaben.at/iad/kaufen-und-verkaufen/d/ps5-1/");
    assert.throws(() => detailUrlFor("https://evil.example/iad/x"));
  });
});
