import test from "node:test";
import assert from "node:assert/strict";
import { MobileApi } from "../src/api/client";
import { kinCode, kinDetails } from "../src/utils/kin";

const code = "VSP-ABCD-EFGH-2345-6789";
test("kin codes accept only the referral link, without public or contribution URL confusion", () => {
  assert.equal(kinCode("  " + code.toLowerCase()), code);
  assert.equal(kinCode("https://vspomin.ai/app/kin#" + code), code);
  for (const s of [
    "https://example.com/app/kin#" + code,
    "https://vspomin.ai/app/contribute/" + code,
    "1",
    "VSP-ABCD",
  ]) {
    assert.equal(kinCode(s), null);
  }
  assert.equal(
    kinDetails({
      id: 1,
      name: "Sample",
      owned: false,
      is_public: false,
      birth_year: null,
      death_year: null,
      maiden_name: null,
      town: null,
    }),
    "",
  );
});

test("authenticated discovery separates kinship, ACL, code rotation and revocation", async () => {
  const calls: unknown[] = [];
  const api = new MobileApi(
    "https://api.example/api/v1",
    { get: async () => null, set: async () => {}, clear: async () => {} },
    async (url, init) => {
      const request = new URL(String(url));
      if (request.pathname.endsWith("/auth/login"))
        return Response.json({ access_token: "fixture", user: { id: 2 } });
      assert.equal(
        new Headers(init?.headers).get("Authorization"),
        "Bearer fixture",
      );
      assert.equal(request.href.includes(code), false);
      calls.push([
        request.pathname,
        init?.method ?? "GET",
        Object.fromEntries(request.searchParams),
        init?.body && JSON.parse(String(init.body)),
      ]);
      return init?.method === "DELETE"
        ? new Response(null, { status: 204 })
        : Response.json({});
    },
  );
  await api.login("kin@example.com", "test");
  const offer = {
    source_id: 2,
    target_id: 3,
    role: "viewer",
    relationship_type: "sibling",
    message: "Наши родители — родные брат и сестра.",
    code,
  } as const;
  const person = { name: "Тест", birth_city: "Тула", birth_date: "1990-01-01", death_date: "2020-01-01" };
  await api.kinSearch(" Тест ", {birth_year: "1990", birth_approx: true, death_year: "2020", town:" Тула "});
  await api.kinMatches(person);
  await api.kinMemory(3, " Пример воспоминания ");
  await api.kinResolve(code);
  await api.kinSettings(3, { mode: "code", town: "", rotate: true });
  await api.kinPropose(offer);
  await api.kinRequests();
  await api.kinRespond(4, true, null);
  await api.kinRespond(5, false, "viewer");
  await api.kinCancel(4);
  await api.kinUnblock(7);
  assert.deepEqual(calls, [
    [
      "/api/v1/kin/search",
      "GET",
      { q: "Тест", birth_year: "1990", birth_approx:"true", death_year:"2020", town: "Тула" },
      undefined,
    ],
    ["/api/v1/kin/matches", "POST", {}, person],
    ["/api/v1/kin/3/memory", "POST", {}, { content: "Пример воспоминания" }],
    ["/api/v1/kin/resolve", "POST", {}, { code }],
    [
      "/api/v1/kin/3/settings",
      "PUT",
      {},
      { mode: "code", town: "", rotate: true },
    ],
    ["/api/v1/kin/requests", "POST", {}, offer],
    ["/api/v1/kin/requests", "GET", {}, undefined],
    [
      "/api/v1/kin/requests/4/respond",
      "POST",
      {},
      { link: true, role: null, block: false },
    ],
    [
      "/api/v1/kin/requests/5/respond",
      "POST",
      {},
      { link: false, role: "viewer", block: false },
    ],
    ["/api/v1/kin/requests/4", "DELETE", {}, undefined],
    ["/api/v1/kin/requests/7/unblock", "POST", {}, undefined],
  ]);
});
