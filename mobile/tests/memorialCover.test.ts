import { test } from "node:test";
import assert from "node:assert/strict";
import { memorialCover } from "../src/utils/memorialCover";
import type { Memorial, Media } from "../src/api/client";

const person: Memorial = { id: 8, name: "Тест", is_public: false };
const photo: Media = { id: 12, memorial_id: 8, media_type: "photo", file_name: "test.jpg", created_at: "2026-01-01" };
test("new covers use the album, white lilies and classic candle", () => {
  const cover = memorialCover(person);
  assert.equal(cover.theme, "album");
  assert.equal(cover.flowers, 19);
  assert.equal(cover.candle, 0);
});
test("preserves legacy carnations, hidden decorations and an empty quote", () => {
  assert.equal(memorialCover({ ...person, appearance_settings: { flowers: "white_carnations" } }).flowers, 1);
  const cover = memorialCover({ ...person, appearance_settings: { theme: "portrait", flowers: "none", candle: "none", quote: "" } });
  assert.equal(cover.theme, "portrait");
  assert.equal(cover.flowers, null);
  assert.equal(cover.candle, null);
  assert.equal(cover.quote, "");
});
test("only shows a specifically selected family photo from the visible memorial", () => {
  const family: Memorial = { ...person, appearance_settings: { theme: "family", family_photo_id: 12 } };
  assert.equal(memorialCover({ ...family, media: [photo] }).familyPhoto, 12);
  for (const media of [[], [{ ...photo, memorial_id: 9 }], [{ ...photo, media_type: "video" }], [{ ...photo, id: 34 }]]) {
    assert.equal(memorialCover({ ...family, media }).familyPhoto, undefined);
  }
  assert.equal(memorialCover({ ...family, media: [photo], cover_photo_id: 12 }).familyPhoto, 12);
  assert.equal(memorialCover({ ...person, media: [photo], appearance_settings: { theme: "family" } }).familyPhoto, undefined);
});

test("every supported scene replaces ornaments without changing saved decorations", () => {
  const ids = ["light","eternal","garden","heritage","cornflowers","velvet","sun","porcelain","lavender","autumn","winter","dawn"];
  const settings = { candle: "lantern", flower_type: "roses", flower_color: "pink", quote: "С теплом" };
  for (const scene of ids) {
    const cover = memorialCover({ ...person, appearance_settings: { ...settings, scene } });
    assert.equal(cover.scene?.id, scene);
    assert.equal(cover.flowers, null);
    assert.equal(cover.candle, null);
    assert.equal(cover.quote, settings.quote);
  }
  for (const scene of [null, "unknown"]) {
    const cover = memorialCover({ ...person, appearance_settings: { ...settings, scene } });
    assert.equal(cover.scene, undefined);
    assert.equal(cover.flowers, 9);
    assert.equal(cover.candle, 3);
  }
});
