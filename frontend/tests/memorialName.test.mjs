import test from 'node:test';import assert from 'node:assert/strict';import {memorialName,matchesMemorial} from '../src/utils/memorialName.js';
test('birth surname follows the full name and search matches tokens in any order',()=>{const p={name:'Калинина Светлана',maiden_name:'Бахар',gender:'female'};assert.equal(memorialName(p),'Калинина Светлана (Бахар)');assert.ok(matchesMemorial(p,'светлана бахар'));assert.ok(matchesMemorial(p,'Бахар Светлана'));assert.ok(!matchesMemorial(p,'Бахар Николай'));assert.equal(memorialName({...p,gender:'male'}),p.name);assert.equal(memorialName({name:p.name}),p.name)})

test('search combines years with name or birth surname and normalizes ё', () => {
  const relative = {name: 'Алёна', maiden_name: 'Лесная', birth_date: '1959-09-10', death_year: 2011}
  assert.ok(matchesMemorial(relative, '1959 алена'))
  assert.ok(matchesMemorial(relative, 'Лесная 2011'))
  assert.ok(!matchesMemorial(relative, 'Алёна 1980'))
})
