import test from 'node:test'
import assert from 'node:assert/strict'
import { applyTheme, applyDecoration, appearancePayload, decorationSets } from '../src/utils/decorationSets.js'

test('all decorations preserve family words, typography and both saved layouts', () => {
  const draft = Object.freeze({quote: 'Наш дом', font: 'lora', layout: {quote:{x:.5,y:.6,scale:1}},layout_mobile:{candle:{x:.2,y:.4,scale:.7}}})
  for (const set of decorationSets) {
    const next = applyDecoration(draft, set)
    for (const key of Object.keys(draft)) assert.deepEqual(next[key], draft[key])
    assert.equal(next.candle,set[5])
    assert.equal(next.flowers,set[3] ? 'red_carnations' : 'none')
  }
})
test('saving never sends device-specific screen measurements', () => {
  const point = {x:.2,y:.4,scale:1}
  const name = {...point,width:142,font:30,requiredHeight:560}
  const payload = appearancePayload({layout:{name},layout_mobile:{name,dates:null}})
  assert.deepEqual(payload,{layout:{name:point},layout_mobile:{name:point}})
  assert.equal(name.width,142)
})

test('themes preserve selected media, ornaments and custom fonts across saves', () => {
  const album = {theme:'album',family_photo_id:42,quote:'Home',font_name:'serif',font:'lora',candle:'votive'}
  const portrait = applyTheme(album,'portrait')
  assert.equal(portrait.font_name, 'sans')
  assert.equal(portrait.font, 'lora')
  const family = applyTheme(portrait,'family')
  assert.equal(appearancePayload(family).family_photo_id,42)
  assert.deepEqual(applyTheme(family,'album'),album)
})
