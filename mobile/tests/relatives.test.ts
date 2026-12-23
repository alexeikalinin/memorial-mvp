import { test } from "node:test";
import assert from "node:assert/strict";
import { groupRelatives } from "../src/utils/relatives";

test("all family cards preserve the saved full name, including initials and parentheses", () => {
  const names = ["Соколова Анна Петровна (Иванова)", "Соколова А.П.", "Mary Ann Smith", "Вера"];
  const links = names.map((name, id) => ({
    id, related_memorial_id: id + 2, related_memorial_name: name, relationship_type: "child",
  }));
  assert.deepEqual(groupRelatives(links, [])[0].people.map(person => person.fullName), names);
});

test("only direct visible relatives appear, grouped with optional years, photos and custom roles", () => {
  const links = [
    { id: 1, related_memorial_id: 2, related_memorial_name: "Анна", relationship_type: "child" },
    { id: 2, related_memorial_id: 3, related_memorial_name: "Соколов Пётр", relationship_type: "parent" },
    { id: 3, related_memorial_id: 4, relationship_type: "custom", custom_label: "Крёстная" },
  ];
  const groups = groupRelatives(links, [
    { memorial_id: 5, birth_year: 1911 },
    { memorial_id: 2, birth_year: 1985, gender: "female" },
    { memorial_id: 3, birth_year: 1920, death_year: 1998, avatar_photo_id: 9, cover_photo_id: 10, gender: "male" },
  ]);
  assert.deepEqual(groups.map(group => group.title), ["Родители", "Дети", "Другие близкие"]);
  assert.equal(groups.flatMap(group => group.people).length, 3);
  assert.equal(groups[0].people[0].label, "Отец");
  assert.equal(groups[0].people[0].years, "1920 – 1998");
  assert.equal(groups[0].people[0].photo, 9);
  assert.equal(groups[1].people[0].years, "Род. 1985");
  assert.equal(groups[2].people[0].label, "Крёстная");
  assert.equal(groups[2].people[0].years, "");
  assert.equal(groupRelatives(links, [])[0].people[0].label, "Родитель");
  assert.deepEqual(groupRelatives([], [{ memorial_id: 1 }]), []);
});

test("partner hearts follow the saved relationship independently of known death years", () => {
  const links = ["spouse", "partner", "ex_spouse", "custom"].map((relationship_type, id) => ({
    id, related_memorial_id: id + 1, relationship_type, custom_label: "Близкий человек",
  }));
  const people = groupRelatives(links, [
    { memorial_id: 1, death_year: 1998 },
    { memorial_id: 2, birth_year: 1880, death_year: null },
    { memorial_id: 4, death_year: 2020 },
  ]).flatMap(group => group.people);
  assert.deepEqual(people.map(person => person.heart), ["heart", "heart", "heart-broken", null]);
  assert.deepEqual(people.map(person => person.deceased), [true, false, false, true]);
  assert.ok(groupRelatives(links, []).every(group => group.people.every(person => !person.deceased)));
});

test("visible branches expand on demand and an automatic portrait never overrides a chosen crop", () => {
  const links = [2, 3, 4, 5].map(id => ({ id, related_memorial_id: id, relationship_type: "child" }));
  const people = groupRelatives(links, [
    { memorial_id: 2, avatar_photo_id: 7, has_more: true },
    { memorial_id: 3, avatar_photo_id: 8, portrait_settings: { avatar: { media_id: 8 } } },
    { memorial_id: 4, cover_photo_id: 9, avatar_photo_id: 9, has_more: false },
    { memorial_id: 99, avatar_photo_id: 11, has_more: true },
  ])[0].people;
  assert.deepEqual(people.map(p => p.hasMore), [true, false, false, false]);
  assert.deepEqual(people.map(p => p.automaticPhoto), [7, undefined, undefined, undefined]);
  assert.deepEqual(people.map(p => p.photo), [7, 8, 9, undefined]);
});

test("one-hop card branches respect edge direction, remove duplicates and exclude hidden nodes", async () => {
  const { branchLinks } = await import("../src/utils/relatives");
  const nodes = [{ memorial_id: 1, name: "Кира" }, { memorial_id: -2, is_card: true, name: "Ольга" },
    { memorial_id: -3, is_card: true, name: "Инна" }];
  const edges = [{ source: 1, target: -2, type: "parent" }, { source: -2, target: 1, type: "child" },
    { source: -3, target: -2, type: "child" }, { source: 1, target: 55, type: "spouse" }];
  const direct = groupRelatives(branchLinks(1, nodes, edges), nodes);
  assert.deepEqual(direct.flatMap(group => group.people).map(p => [p.id, p.isCard]), [[-2, true]]);
  assert.deepEqual(branchLinks(-2, nodes, edges).map(link => [link.related_memorial_id, link.relationship_type]),
    [[1, "child"], [-3, "parent"]]);
});

test("oak and list keep the same generations without inferring a generation for custom links", async () => {
  const { familyGenerations } = await import("../src/utils/relatives");
  const links = ["child", "grandparent", "sibling", "ex_spouse", "step_parent", "custom", "grandchild"].map((relationship_type, i) => ({
    id: i + 1, related_memorial_id: i + 1, related_memorial_name: "Родной " + i, relationship_type,
  }));
  const rows = familyGenerations(links, [{ memorial_id: -1, is_card: true }, { memorial_id: 22 }], { id: -1, name: "Ольга" });
  assert.deepEqual(rows.map(row => row.people.map(member => member.id)), [[2], [5], [-1, 4, 3], [1], [7], [6]]);
  assert.equal(rows[2].people[0].isCard, true);
  assert.equal(rows[2].people[1].heart, "heart-broken");
  assert.equal(rows.at(-1)?.title, "Другие близкие");
});
