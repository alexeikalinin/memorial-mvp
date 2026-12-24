import assert from 'node:assert/strict'
import test from 'node:test'
import { movableRows, moveOakGroup } from '../src/utils/oakArrangement.js'

const group = (level, ...ids) => ({level, members:ids.map(memorial_id => ({memorial_id, is_card:memorial_id < 0}))})
const visible = [group(0,1),group(1,2,3),group(1,-1),group(1,4,-2),group(1,5)]
const row = movableRows(new Map(visible.map(g => [g,{}]))).get(1)

test('moving a frame keeps the couple together and excludes private-only cards', () => {
  assert.equal(row.length,3)
  assert.deepEqual(moveOakGroup([],row,0,2),[['4','5','2','3']])
})

test('unloaded and hidden branches retain their slots and other generations stay intact', () => {
  const saved = [['7','8'],['2','3','9','4','5']]
  assert.deepEqual(moveOakGroup(saved,row,2,1),[['7','8'],['2','3','9','5','4']])
  assert.equal(moveOakGroup(saved,row,0,-1),saved)
  assert.equal(moveOakGroup(saved,row,2,3),saved)
})
