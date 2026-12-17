// Keep these values within the existing MemorialAppearance contract.
export const decorationSets = [
  ['white', 'Белые лилии', 'White lilies', 'lilies', 'white', 'lantern'],
  ['rose', 'Чайные розы', 'Pink roses', 'roses', 'pink', 'pillar'],
  ['violet', 'Сиреневые астры', 'Violet asters', 'asters', 'purple', 'votive'],
  ['gold', 'Золотые герберы', 'Golden gerberas', 'gerberas', 'yellow', 'beeswax'],
  ['red', 'Красные гвоздики', 'Red carnations', 'carnations', 'red', 'memorial_glass'],
  ['light', 'Только свеча', 'Candle only', null, null, 'classic'],
]

export function applyDecoration(current, set) {
  const [, , , type, color, candle] = set
  if (!type) return { ...current, flowers: 'none', candle }
  return { ...current, flowers: 'red_carnations', flower_type: type, flower_color: color, candle }
}

// Measurements such as text width and requiredHeight belong only to this screen.
export function appearancePayload(draft) {
  const result = { ...draft }
  for (const key of ['layout', 'layout_mobile']) {
    if (!draft[key]) continue
    result[key] = {}
    for (const kind of ['name', 'dates', 'quote', 'flowers', 'candle']) {
      const item = draft[key][kind]
      if (!item) continue
      const { x, y, scale } = item
      result[key][kind] = { x, y, scale }
    }
  }
  return result
}
