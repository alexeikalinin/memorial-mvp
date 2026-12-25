import { test } from 'node:test';
import assert from 'node:assert/strict';
import { personDates } from '../src/utils/personDates';
test('calendar dates preserve leap days and allow clearing missing dates',()=>{
 assert.deepEqual(personDates('2000-02-29',''),{birth_date:'2000-02-29T00:00:00',death_date:null});
 assert.deepEqual(personDates('',''),{birth_date:null,death_date:null});
});
test('impossible dates and reversed life dates fail before saving',()=>{
 for(const date of ['2001-02-29','1961-04-31','1961-13-01','17.05.1961'])assert.throws(()=>personDates(date,''));
 assert.throws(()=>personDates('2000-01-02','2000-01-01'));
});

import { changeDatePart, dateParts } from "../src/utils/personDates";
test("day and month advance only on complete segments; clearing the last part removes the date", () => {
 let value = "";
 for(const [index,input,advance] of [[0,"2",false],[0,"29",true],[1,"0",false],[1,"02",true],[2,"2000",false]] as const) {
   const next = changeDatePart(value,index,input);
   assert.equal(next.advance,advance);
   value = next.value;
 }
 assert.equal(value,"2000-02-29");
 assert.deepEqual(dateParts(value), ["29","02","2000"]);
 value = changeDatePart(value,1,"").value;
 assert.throws(()=>personDates("",value),/Дата ухода введена не полностью/);
 for(const index of [0,2]) value = changeDatePart(value,index,"").value;
 assert.equal(value,"");
});
test("paste local or ISO dates without swapping day and month; reject malformed dates", () => {
 for(const input of ["17051961","17.05.1961","17/5/1961","1961-05-17"]) {
   assert.equal(changeDatePart("",0,input).value,"1961-05-17");
 }
 assert.equal(changeDatePart("1961-05-17",1,"too long").value,"1961-05-17");
 assert.throws(()=>personDates("0000-01-01",""),/Дата рождения/);
 assert.throws(()=>personDates(changeDatePart("",0,"29021900").value,""),/Дата рождения/);
});
