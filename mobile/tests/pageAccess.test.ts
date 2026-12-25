import { test } from "node:test";
import assert from "node:assert/strict";
import { MobileApi } from "../src/api/client";

test("mobile access actions use authenticated page routes and distinguish owner decisions", async () => {
  const calls: unknown[] = [];
  const api = new MobileApi("https://api.example/api/v1", {
    get: async () => null, set: async () => {}, clear: async () => {},
  }, async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/auth/login")) return Response.json({ access_token: "test-session", user: { id: 1 } });
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test-session");
    calls.push([path.replace("/api/v1/memorials/", ""), init?.method ?? "GET", init?.body && JSON.parse(String(init.body))]);
    if (init?.method === "DELETE" || path.endsWith("/reject")) return new Response(null, { status: 204 });
    return Response.json({});
  });
  await api.login("owner@example.com", "test");
  await api.grantAccess(3, " Person@Example.com ", "viewer");
  await api.updateAccess(3, 5, "editor");
  await api.revokeAccess(3, 5);
  await api.accessRequests(3);
  await api.reviewAccess(3, 9, "approve");
  await api.reviewAccess(3, 11, "reject");
  await api.transferOwnership(3, " Person@Example.com ", false);
  await api.ownershipTransfers();
  for (const decision of ["accept", "reject", "cancel"] as const) await api.respondToTransfer(6, decision);
  assert.deepEqual(calls, [
    ["3/access", "POST", { email: "person@example.com", role: "viewer" }],
    ["3/access/5", "PATCH", { role: "editor" }],
    ["3/access/5", "DELETE", undefined],
    ["3/access/requests", "GET", undefined],
    ["3/access/requests/9/approve", "POST", undefined],
    ["3/access/requests/11/reject", "POST", undefined],
    ["3/ownership/transfer", "POST", { email: "person@example.com", keep_editor: false }],
    ["ownership/transfers", "GET", undefined],
    ["ownership/transfers/6/respond", "POST", { decision: "accept" }],
    ["ownership/transfers/6/respond", "POST", { decision: "reject" }],
    ["ownership/transfers/6/respond", "POST", { decision: "cancel" }],
  ]);
});
