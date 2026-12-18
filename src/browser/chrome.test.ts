import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isAllowedHost, mayRequest, sendWindow } from "./chrome.ts";

describe("agent browser network lock", () => {
  it("only reads willhaben", () => {
    assert.equal(mayRequest("GET", "https://www.willhaben.at/iad/kaufen-und-verkaufen/marktplatz?keyword=ps5"), true);
    assert.equal(mayRequest("GET", "https://cache.willhaben.at/mmo/1/x.jpg"), true);
    assert.equal(mayRequest("GET", "https://tracker.example.com/pixel.gif"), false);
    assert.equal(isAllowedHost("willhaben.at.evil.com"), false);
  });

  it("never sends anything", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      assert.equal(mayRequest(method, "https://www.willhaben.at/iad/message"), false);
    }
  });

  it("lets inline page data through", () => {
    assert.equal(mayRequest("GET", "data:image/png;base64,AAAA"), true);
  });
});

describe("sending window (real mode, after the presenter's click)", () => {
  it("is closed by default, so nothing is ever posted", () => {
    assert.equal(sendWindow.open, false);
    assert.equal(mayRequest("POST", "https://www.willhaben.at/iad/message"), false);
  });

  it("while one approved message is sent, willhaben may receive it – nobody else", () => {
    sendWindow.open = true;
    try {
      assert.equal(mayRequest("POST", "https://www.willhaben.at/webapi/message"), true);
      assert.equal(mayRequest("POST", "https://tracker.example.com/collect"), false);
    } finally {
      sendWindow.open = false;
    }
    assert.equal(mayRequest("POST", "https://www.willhaben.at/webapi/message"), false);
  });
});
