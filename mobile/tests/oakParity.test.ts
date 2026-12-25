import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { joinOak, layoutOak } from "../src/utils/FamilyOak";
import { buildOak, layoutOak as webLayout } from "../../frontend/src/utils/familyOak.js";
import { nativeOakSource, destination } from "../scripts/sync-oak.mjs";

test("native oak uses the current web model and geometry", () => {
  assert.equal(readFileSync(destination, "utf8"), nativeOakSource(), "Run node mobile/scripts/sync-oak.mjs");
});

test("branch expansion, different focus and saved rows keep the same order on both clients", () => {
  const nodes = [1,2,3,4,5,6,7,8,9,10,-1].map(memorial_id=>({memorial_id,name:"Person "+memorial_id}));
  const edges = [
    [1,2,"spouse"],[3,4,"spouse"],[1,5,"child"],[2,5,"child"],[1,6,"child"],
    [2,6,"child"],[5,7,"spouse"],[6,8,"spouse"],[3,8,"child"],[4,8,"child"],[3,9,"child"],
    [9,10,"spouse"],[9,-1,"child"],
  ].map(([source,target,type])=>({source:Number(source),target:Number(target),type:String(type)}));
  const graph = joinOak(6,{nodes:[...nodes].reverse(),edges:[...edges].reverse()});
  for (const rows of [undefined,[["9","10","7","5","6","8"]]]) {
    const web = buildOak({nodes,edges,root_id:6},rows);
    const webRows = new Map<number,number[]>();
    for (const [group, point] of webLayout(web,new Set()).positions) {
      const people = webRows.get(point.y) ?? [];
      for (const member of group.members) people.push(member.memorial_id);
      webRows.set(point.y,people);
    }
    const expected = [...webRows.values()].reverse();
    assert.deepEqual(expected[1],rows ? [9,10,7,5,6,8] : [7,5,6,8,9,10]);
    for (const focus of [6,1,-1]) {
      const tree = layoutOak(graph,focus,rows);
      assert.deepEqual(tree.rows.map(r=>r.people.map(p=>p.id)),expected);
      const x = (id:number) => tree.points.find(p=>p.person.id===id)!.x;
      for (const row of expected) assert.deepEqual([...row].sort((a,b)=>x(a)-x(b)),row);
    }
  }
});
