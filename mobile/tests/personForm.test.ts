import {test} from "node:test";
import assert from "node:assert/strict";
import {personDraft, personPayload} from "../src/utils/personForm";
import {fullLifeDates} from "../src/utils/personDates";

test("identity requires patronymic choice, place and date precision",()=>{
 const p=personDraft();
 p.surname="Смирнов";p.given="Пётр";
 assert.throws(()=>personPayload(p),/отчество/);
 p.none=true;
 assert.throws(()=>personPayload(p),/место/);
 p.unknown=true;
 assert.throws(()=>personPayload(p),/дату/);
 p.birth.mode="year";p.birth.year="1951";
 p.death.date="2019-04-15";
 const dto=personPayload(p);
 assert.equal(dto.name,"Смирнов Пётр");assert.equal(dto.birth_date,null);
 assert.equal(dto.birth_year_only,1951);assert.equal(dto.death_year_only,null);
 assert.equal(fullLifeDates(dto),"1951 — 15.04.2019");
 p.death.mode="year";p.death.year="1920";
 assert.throws(()=>personPayload(p),/раньше/);
 p.death.mode="unknown";
 assert.equal(personPayload(p).death_date,null);
 assert.equal(personPayload(p).death_year_only,null);
});
test("preserve legacy name without inferring parts",()=>{
 const p=personDraft({id:4,name:"Мама",is_public:false});
 const dto=personPayload(p);
 assert.equal(dto.name,"Мама");assert.equal("given_name" in dto,false);
});
