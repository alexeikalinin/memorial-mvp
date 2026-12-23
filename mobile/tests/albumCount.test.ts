import { test } from "node:test";
import assert from "node:assert/strict";
import { albumCount } from "../src/utils/albumCount";

test("album counts use the Russian singular, plural and teens", () => {
  assert.equal(albumCount(1, "stories"), "1 сохранённая история");
  assert.equal(albumCount(2, "stories"), "2 сохранённые истории");
  assert.equal(albumCount(11, "stories"), "11 сохранённых историй");
  assert.equal(albumCount(21, "media"), "21 материал");
  assert.equal(albumCount(114, "media"), "114 материалов");
});
