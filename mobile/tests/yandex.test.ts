import { test } from "node:test";
import assert from "node:assert/strict";
import { MobileApi } from "../src/api/client";
import { yandexResult, YANDEX_RETURN_URI } from "../src/auth/yandexResult";

const challenge = "a".repeat(43);
const code = "b".repeat(43);
const target = YANDEX_RETURN_URI + "?attempt=" + challenge;

test("Yandex returns only a single bound ticket, with recoverable cancellation and duplicate account errors", () => {
  assert.equal(yandexResult(target + "&yandex_code=" + code, challenge), code);
  assert.equal(yandexResult(target + "&yandex_error=cancelled", challenge), false);
  assert.throws(() => yandexResult(target + "&yandex_error=existing_account", challenge), /привяжите/);
  for (const url of [
    "https://oauth/callback?attempt=" + challenge + "&yandex_code=" + code,
    target + "&code=" + code,
    target + "&yandex_code=short",
    target + "&yandex_code=" + code + "&yandex_error=cancelled",
    target + "&yandex_code=" + code + "&attempt=" + challenge,
    target + "&yandex_code=" + code + "&yandex_code=" + code,
    target + "&yandex_code=" + code + "#access_token=test",
    target.replace(challenge, code) + "&yandex_code=" + code,
  ]) assert.throws(() => yandexResult(url, challenge));
});

test("Yandex only stores the session after /me confirms the new account", async () => {
  let token = "";
  let verified = false;
  const api = new MobileApi("https://api.example/api/v1", {
    get: async () => null,
    set: async value => { token = value; },
    clear: async () => { token = ""; },
  }, async (url, init) => {
    const path = new URL(String(url)).pathname;
    const auth = new Headers(init?.headers).get("authorization");
    if (path === "/api/v1/auth/yandex/mobile/status") return Response.json({ enabled: true });
    if (path === "/api/v1/auth/yandex/exchange") {
      assert.equal(auth, null);
      assert.deepEqual(JSON.parse(String(init?.body)), { code, verifier: "v".repeat(64) });
      return Response.json({ access_token: "fresh" });
    }
    assert.equal(path, "/api/v1/auth/me");
    assert.equal(auth, "Bearer fresh");
    assert.equal(token, "");
    return verified ? Response.json({ id: 17 }) : Response.json({}, {status: 401});
  });
  assert.equal((await api.yandexStatus()).enabled, true);
  await assert.rejects(api.completeYandex("v".repeat(64), code));
  assert.equal(api.hasSession(), false);
  verified = true;
  assert.equal((await api.completeYandex("v".repeat(64), code)).id, 17);
  assert.equal(token, "fresh");
});
