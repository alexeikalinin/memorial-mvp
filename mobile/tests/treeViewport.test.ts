import { test } from "node:test";
import assert from "node:assert/strict";
import { constrain, gesture, maxZoom, minZoom, moveTree, zoomAt } from "../src/utils/treeViewport";

const origin = { x: 15, y: 233 };
const view = { x: -40, y: -70, scale: 1 };
const touch = (x: number, y: number) => ({ pageX: x + origin.x, pageY: y + origin.y });

test("a pinch follows its midpoint relative to the tree, including a scrolled header", () => {
  const from = gesture([touch(50,90), touch(150,90)]);
  const to = gesture([touch(230,110), touch(30,110)]);
  const next = moveTree(view, from, to, origin);
  assert.equal(next.scale, 2);
  assert.equal(next.x + 140 * next.scale, 130);
  assert.equal(next.y + 160 * next.scale, 110);
  assert.deepEqual(moveTree(next, to, from, origin), view);
});

test("one finger pans, changing the number of touches does not jump", () => {
  const one = gesture([touch(90, 90)]);
  const two = gesture([touch(90, 90), touch(110, 110)]);
  assert.deepEqual(moveTree(view, one, gesture([touch(110, 60)]), origin), { ...view, x: -20, y: -100 });
  assert.deepEqual(moveTree(view, two, one, origin), view);
  assert.deepEqual(moveTree(view, one, two, origin), view);
});

test("zoom limits and pan limits keep both ends reachable and center a small tree", () => {
  const frame = { width: 310, height: 350 };
  const tree = { width: 700, height: 500 };
  assert.equal(zoomAt(view, 100, origin).scale, maxZoom);
  assert.equal(zoomAt(view, 0, origin).scale, minZoom);
  assert.deepEqual(constrain({x: 9999,y: 9999,scale:1}, tree, frame), {x: 8, y: 22, scale:1});
  assert.deepEqual(constrain({x:-9999,y:-9999,scale:2}, tree, frame), {x:-1098, y:-672, scale:2});
  assert.deepEqual(constrain({ ...view, scale: 0.4 }, tree, frame), {x:15, y:75, scale:0.4});
});
