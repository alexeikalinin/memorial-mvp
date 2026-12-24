// The shared layout contains only the IDs of memorials. A private card never
// appears in the payload, even when it shares a frame with a memorial.
export function movableIds(group) {
  return group.members.filter(p => !p.is_card && /^[1-9]\d*$/.test(String(p.memorial_id)))
    .map(p => String(p.memorial_id))
}

export function movableRows(positions) {
  const rows = new Map()
  for (const group of positions.keys()) {
    if (!movableIds(group).length) continue
    if (!rows.has(group.level)) rows.set(group.level, [])
    rows.get(group.level).push(group)
  }
  return rows
}

export function moveOakGroup(saved, row, from, to) {
  if (from === to || !row[from] || !row[to]) return saved
  const next = row.slice()
  next.splice(to, 0, ...next.splice(from, 1))
  const ordered = next.flatMap(movableIds)
  const known = new Set(ordered)
  // Keep unloaded and collapsed members at their previous slots. Other
  // generations may have been edited while viewing a different branch.
  const result = []
  let merged = null
  for (const ids of saved) {
    if (!Array.isArray(ids)) continue
    const valid = ids.map(String).filter(id => /^[1-9]\d*$/.test(id))
    if (!valid.some(id => known.has(id))) result.push(valid)
    else if (!merged) {
      let cursor = 0
      merged = valid.map(id => known.has(id) ? ordered[cursor++] : id).filter(Boolean)
      merged.push(...ordered.slice(cursor))
    } else {
      result.push(valid.filter(id => !known.has(id)))
    }
  }
  result.push(merged || ordered)
  return result
}
