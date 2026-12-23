import assert from "node:assert/strict";
import { test } from "node:test";
import { memorialActions } from "../src/utils/memorialActions";

test("private page never enables a public link and only its owner can offer an invitation", () => {
  for (const role of ["owner", "editor", "viewer", null] as const) {
    const actions = memorialActions({ current_user_role: role, is_public: false });
    assert.equal(actions.publicLink, false);
    assert.equal(actions.invite, role === "owner");
    assert.equal(actions.share, role === "owner");
    assert.equal(actions.memories, role !== null);
    assert.equal(actions.addMemory, role === "owner" || role === "editor");
  }
  assert.equal(memorialActions(null).share, false);
});

test("public guests can submit a moderated memory but cannot edit or invite", () => {
  for (const role of ["viewer", null] as const) {
    assert.deepEqual(memorialActions({ is_public: true, current_user_role: role }),
      { publicLink: true, invite: false, edit: false, share: true, memories: true, addMemory: true });
  }
});
