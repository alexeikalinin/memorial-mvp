import { oakColumns } from './familyOakGraph.js'
export { buildOak } from './familyOakGraph.js'

export function compactName(name = '') {
  const parts = (name || '').replace(/\([^)]*\)/g, '').trim().split(/\s+/)
  if (parts.length < 2) return parts[0]
  const surname = /[а-яё]/i.test(parts[0]) ? parts.shift() : parts.pop()
  const initials = parts.flatMap(part => part.split('.')).filter(Boolean)
    .map(part => part[0].toLocaleUpperCase() + '.').join('')
  return [surname, initials].join(' ')
}

export function lifeYears(node) {
  return [node.birth_year || (node.death_year ? '?' : ''), node.death_year].filter(Boolean).join('–')
}

const coupleTypes = new Set(['spouse', 'partner'])

// Shared descendants remain visible as long as another visible parent branch reaches them.
function visibleGroups(model, folded) {
  const visible = new Set()
  for (const group of model.ordered) {
    if (!group.parents.size || [...group.parents].some(p => visible.has(p) && !folded.has(p.id))) {
      visible.add(group)
    }
  }
  return visible
}

export function revealOak(group, folded) {
  const next = new Set(folded), seen = new Set()
  function visit(unit) {
    if (!unit || seen.has(unit)) return
    seen.add(unit)
    for (const parent of unit.parents) {
      next.delete(parent.id)
      visit(parent)
    }
  }
  visit(group)
  return next
}

export function initialOakFolds(model) {
  if (model.byPerson.size <= 22) return new Set()
  const closed = new Set(model.ordered.filter(g => g.children.size).map(g => g.id))
  // Keep the focal person's ancestors and a central line of descent in view.
  let unit = model.root
  while (unit) {
    closed.delete(unit.id)
    // Include both leaf families when their children still fit in a single row.
    if (unit.children.size <= 2 && [...unit.children].every(c => c.children.size <= 2 &&
      [...c.children].every(k => !k.children.size))) {
      unit.children.forEach(c => closed.delete(c.id))
    }
    unit = [...unit.children][Math.floor(unit.children.size / 2)]
  }
  return revealOak(model.root, closed)
}

function attachment(group, ids) {
  if (group.members.length !== 2 || ids.size !== 1) return 0
  return ids.has(String(group.members[0].memorial_id)) ? -72 : 72
}

function hiddenDescendants(group, visible) {
  const stack = [...group.children], visited = new Set()
  let count = 0
  while (stack.length) {
    const item = stack.pop()
    if (visited.has(item)) continue
    visited.add(item)
    if (!visible.has(item)) count += item.members.length
    stack.push(...item.children)
  }
  return count
}

export function layoutOak(model, folded, rowHeights = new Map()) {
  const visible = visibleGroups(model, folded)
  const { rows, width: contentWidth, centers } = oakColumns([...visible], folded, 144, 22)
  const positions = new Map(), lines = []
  const levels = [...rows.keys()].sort((a, b) => b - a)
  const width = contentWidth + 36
  let height = 32
  for (const level of levels) {
    const rowHeight = Math.max(174, rowHeights.get(level) || 0)
    const y = height + rowHeight / 2
    height += rowHeight + 48
    const row = rows.get(level)
    for (const g of row) {
      const x = 18 + centers.get(g)
      const hidden = folded.has(g.id) ? hiddenDescendants(g, visible) : 0
      positions.set(g, { x, y, hidden, top: y - rowHeight / 2, bottom: y + rowHeight / 2 })
      if (!folded.has(g.id)) for (const child of g.children) {
        const pos = positions.get(child)
        const edge = model.endpoints.get(g.id + ':' + child.id)
        const start = x + attachment(g, edge.from)
        const end = pos.x + attachment(child, edge.to)
        const mid = (y - rowHeight / 2 + pos.bottom) / 2
        lines.push({ d: `M${start} ${y-65} C${start} ${mid-22} ${end} ${mid+22} ${end} ${pos.y+65}` })
      }
    }
  }
  const unions = []
  for (const { a, b, type, source, target } of model.crossLinks) {
    const p = positions.get(a), q = positions.get(b)
    if (!p || !q) continue
    if (['sibling', 'half_sibling'].includes(type) && [...a.parents].some(parent => b.parents.has(parent))) continue
    if (type === 'ex_spouse' || coupleTypes.has(type)) {
      const x1 = p.x + attachment(a, new Set([source]))
      const x2 = q.x + attachment(b, new Set([target]))
      const adjacent = p.y === q.y && Math.abs(Math.abs(x1 - x2) - 166) < 1
      const y = adjacent ? p.y : Math.min(p.top, q.top) - 23
      unions.push({ x: (x1+x2)/2, y, former: type === 'ex_spouse' })
      lines.push({ secondary: type === 'ex_spouse', d: `M${x1} ${p.y} V${y} H${x2} V${q.y}` })
      continue
    }
    const y = Math.min(p.top, q.top) - 22
    lines.push({ secondary: true, d: `M${p.x} ${p.y-50} V${y} H${q.x} V${q.y-50}` })
  }
  return { positions, width, height, lines, unions, count: [...visible].reduce((sum, g) => sum + g.members.length, 0) }
}

// Different branches may reach the same person through a marriage or a sibling.
export function mergeBranch(graph, branch) {
  const people = new Map(graph.nodes.map(n => [n.memorial_id, n]))
  const origin = people.get(branch.root_id)
  if (!origin) return graph
  for (const n of branch.nodes) {
    const existing = people.get(n.memorial_id)
    people.set(n.memorial_id, { ...n, generation: existing?.generation ?? (origin.generation + n.generation) })
  }
  const adjacent = new Map([...people.keys()].map(id => [id, new Set()]))
  const edges = new Map()
  for (const edge of [...graph.edges, ...branch.edges]) {
    const { source, target, type } = edge
    adjacent.get(source).add(target)
    adjacent.get(target).add(source)
    edges.set([Math.min(source, target), Math.max(source, target), type].join('/'), edge)
  }
  return { ...graph, edges: [...edges.values()], nodes: [...people.values()].map(n => ({
    ...n, has_more: n.neighbor_count > adjacent.get(n.memorial_id).size,
  })) }
}
