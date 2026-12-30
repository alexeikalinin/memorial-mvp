import assert from "node:assert/strict";
import { test } from "node:test";
import chapters from "../src/cinema.json";
import { canStartIntro, durationFor, guideGesture, introKey, lastChapter } from "../src/utils/albumGuide";

test("the first film is for a plain home visit, including older accounts without a server flag", () => {
  assert.equal(canStartIntro({}, {}), true);
  assert.equal(canStartIntro({ intro_seen: false }, {}), true);
  assert.equal(canStartIntro({ intro_seen: true }, {}), false);
  for (const role of ["is_admin", "is_demo", "is_service_owner"]) {
    assert.equal(canStartIntro({ [role]: true }, {}), false);
  }
  for (const params of [{ scope: "public" }, { album: "favorites" }, { invite: "link" }, { q: "name" }, { ref: "2" }]) {
    assert.equal(canStartIntro({}, params), false);
  }
});

test("the fallback does not suppress another account or the same ID on a different server", () => {
  const base = "https://api.example/api/v1";
  assert.match(introKey(base, 123), /^[a-zA-Z0-9._-]+$/);
  assert.notEqual(introKey(base, 123), introKey(base, 456));
  assert.notEqual(introKey(base, 123), introKey("http://127.0.0.1:8080/api/v1", 123));
});

test("an introduction and seven chapters have reading time proportional to their text", () => {
  assert.equal(lastChapter, 7);
  chapters.forEach((chapter, i) => {
    assert.equal(chapter.length, 4);
    assert.ok(durationFor(i) >= 8500);
  });
  assert.ok(durationFor(3) > durationFor(0));
});

test("cinema uses side taps and directional swipes, ignoring holds and scrolling", () => {
  assert.equal(guideGesture(130,390,5,3,180), -1);
  assert.equal(guideGesture(190,390,0,1,170), 1);
  assert.equal(guideGesture(40,390,-60,10,400), 1);
  assert.equal(guideGesture(240,390,80,-22,190), -1);
  assert.equal(guideGesture(240,390,5,2,450), 0);
  assert.equal(guideGesture(240,390,44,80,220), 0);
});
