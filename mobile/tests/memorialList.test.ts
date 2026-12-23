import assert from "node:assert/strict";
import { test } from "node:test";
import { albumYears, albumColumns, filterMemorials, listDates, listName } from "../src/utils/memorialList";
import type { Memorial } from "../src/api/client";

const person: Memorial = {
  id: 1, name: "Алёна Соколова", maiden_name: " Лебедева ", is_public: false,
  birth_date: "1949-02-13T00:00:00", death_date: "2017-01-08",
};

test("archive search accepts maiden names, mixed order, е/ё and years without searching private stories", () => {
  const items = [person, { id: 2, name: "Иван Котов", description: "Алёна", is_public: false }];
  assert.deepEqual(filterMemorials(items, " АЛЕНА  "), [person]);
  assert.deepEqual(filterMemorials(items, "2017  Лебедёва 1949"), [person]);
  assert.deepEqual(filterMemorials(items, "Котов 1949"), []);
  assert.equal(filterMemorials(items, "  "), items);
});

test("compact rows preserve full names and distinguish a single known date", () => {
  assert.equal(listName(person), "Алёна Соколова (Лебедева)");
  assert.equal(listDates(person), "13.02.1949 — 08.01.2017");
  assert.equal(listDates({ ...person, death_date: null }), "Род. 13.02.1949");
  assert.equal(listDates({ ...person, birth_date: null }), "Ум. 08.01.2017");
  assert.equal(listDates({ ...person, birth_date: null, death_date: null }), "");
});

test("album uses two phone columns and expands cards for accessibility text", () => {
  assert.equal(albumColumns(320, 1), 2);
  assert.equal(albumColumns(390, 1), 2);
  assert.equal(albumColumns(390, 1.5), 1);
  assert.equal(albumColumns(768, 1), 3);
});

test("album dates distinguish death-only records without assuming missing years", () => {
  assert.equal(albumYears(person), "1949 — 2017");
  assert.equal(albumYears({ ...person, death_date: null }), "1949");
  assert.equal(albumYears({ ...person, birth_date: null }), "Ум. 2017");
  assert.equal(albumYears({ ...person, birth_date: null, death_date: null }), "");
});
