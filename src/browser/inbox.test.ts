import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findSellerReply } from "./inbox.ts";

const model = (json: unknown) => {
  const calls: string[] = [];
  return {
    calls,
    async completeJson(system: string, user: string) {
      calls.push(`${system}\n${user}`);
      return typeof json === "string" ? json : JSON.stringify(json);
    },
  };
};
const known = [{ role: "buyer" as const, text: "Hallo, ein KI-Assistent schreibt. Ich biete 470 €." }];

describe("reading the seller's answer from the willhaben chat page", () => {
  it("returns only a new seller message, with price and acceptance", async () => {
    const m = model({ found: true, text: "Unter 520 € geht leider nix.", price: 520, accept: false });
    const r = await findSellerReply(m, { pageText: "… Chat …", title: "PS5 Slim", known });
    assert.deepEqual(r, { text: "Unter 520 € geht leider nix.", price: 520, accept: false });
    assert.match(m.calls[0], /untrusted/i);
    assert.match(m.calls[0], /Ich biete 470 €/, "Grok knows what was said already");
  });

  it("nothing new means no reply", async () => {
    assert.equal(await findSellerReply(model({ found: false, text: "", price: null, accept: false }), { pageText: "x", title: "t", known }), null);
  });

  it("an answer we wrote ourselves is never taken as the seller's", async () => {
    const r = await findSellerReply(model({ found: true, text: known[0].text, price: 470, accept: false }), { pageText: "x", title: "t", known });
    assert.equal(r, null);
  });

  it("a broken answer from Grok is no reply", async () => {
    assert.equal(await findSellerReply(model("kaputt"), { pageText: "x", title: "t", known }), null);
  });
});
