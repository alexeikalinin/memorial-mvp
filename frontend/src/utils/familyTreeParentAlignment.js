// Translate an entire generation when centering ancestors. Moving individual
// parents tears apart their sibling/couple blocks as soon as they have children.
export function alignParentGroups(positions, edges, width=90, gap=40, minX=168) {
  const out = Object.fromEntries(Object.entries(positions).map(([id,p]) => [id,{...p}]))
  const rows = new Map()
  for (const [id,p] of Object.entries(out)) {
    if (!rows.has(p.y)) rows.set(p.y, [])
    rows.get(p.y).push(id)
  }
  const normalized = new Map()
  for (const e of edges) {
    let parent, child
    if (['parent','adoptive_parent','step_parent'].includes(e.type)) { parent=String(e.target); child=String(e.source) }
    if (['child','adoptive_child','step_child'].includes(e.type)) { parent=String(e.source); child=String(e.target) }
    if (out[parent] && out[child] && out[parent].y < out[child].y) normalized.set(`${parent}:${child}`, {parent,child})
  }
  for (const [y,ids] of [...rows].sort((a,b) => b[0]-a[0])) {
    const links = [...normalized.values()].filter(e => out[e.parent].y === y)
    if (!links.length) continue
    const parentIds = [...new Set(links.map(e=>e.parent))]
    const childIds = [...new Set(links.map(e=>e.child))]
    const center = list => (Math.min(...list.map(id=>out[id].cx))+Math.max(...list.map(id=>out[id].cx)))/2
    const delta = Math.max(Math.max(minX, width + gap)-Math.min(...ids.map(id=>out[id].x)), center(childIds)-center(parentIds))
    for (const id of ids) { out[id].x += delta; out[id].cx += delta }
  }
  return out
}
