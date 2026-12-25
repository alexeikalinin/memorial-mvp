import assert from "node:assert/strict";
import { test } from "node:test";
import chapters from "../src/cinema.json";
import { durationFor, guideGesture, lastChapter } from "../src/utils/albumGuide";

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
