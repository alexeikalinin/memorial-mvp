import { relationshipDepth } from './familyTreeRelationshipDepth.js'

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

const parentTypes = new Set(['parent', 'step_parent', 'adoptive_parent'])
const childTypes = new Set(['child', 'step_child', 'adoptive_child'])
const coupleTypes = new Set(['spouse', 'partner'])

// Only unambiguous current couples share a frame. Parenthood alone never implies marriage.
export function buildOak({ nodes, edges, root_id }) {
  const records = new Map(nodes.map(n => [String(n.memorial_id), n]))
  const levels = relationshipDepth(nodes, edges)
  const partners = new Map(nodes.map(n => [String(n.memorial_id), new Set()]))
  const links = edges.map(e => ({ ...e, source: String(e.source), target: String(e.target) }))
    .filter(e => e.source !== e.target && records.has(e.source) && records.has(e.target))
  for (const { source, target, type } of links) {
    if (!coupleTypes.has(type)) continue
    partners.get(source).add(target)
    partners.get(target).add(source)
  }
  const byPerson = new Map(), groups = []
  for (const [id, person] of records) {
    if (byPerson.has(id)) continue
    const group = { id, level: levels[id], members: [person], parents: new Set(), children: new Set() }
    const matches = partners.get(id)
    const [other] = matches
    if (matches.size === 1 && partners.get(other).size === 1) {
      group.members.push(records.get(other))
      byPerson.set(other, group)
    }
    byPerson.set(id, group)
    groups.push(group)
  }
  const crossLinks = new Map(), endpoints = new Map()
  for (const { source, target, type } of links) {
    const a = byPerson.get(source), b = byPerson.get(target)
    if (a === b) continue
    const [parent, child] = parentTypes.has(type) ? [b, a] : [a, b]
    if ((parentTypes.has(type) || childTypes.has(type)) && parent.level < child.level) {
      parent.children.add(child)
      child.parents.add(parent)
      // Preserve which member of a couple is actually related to the other generation.
      const key = parent.id + ':' + child.id
      if (!endpoints.has(key)) endpoints.set(key, { from: new Set(), to: new Set() })
      const edge = endpoints.get(key)
      edge.from.add(parent === a ? source : target)
      edge.to.add(parent === a ? target : source)
    } else {
      const key = [source, target].sort().join(':')
      crossLinks.set(key, { a, b, type, source, target })
    }
  }
  const ordered = groups.slice().sort((a, b) => a.level - b.level)
  // Order each generation by its parents, with couples joining two
  // branches at their shared boundary. Keep this order when branches fold.
  const rank = new Map()
  for (const level of new Set(ordered.map(g => g.level))) {
    const row = ordered.filter(g => g.level === level)
    const center = new Map()
    for (const g of row) {
      const parents = [...g.parents]
      const mean = list => list.reduce((sum, p) => sum + rank.get(p), 0) / list.length
      center.set(g, parents.length ? mean(parents) : Infinity)
      if (parents.length > 1 && g.members.length === 2) {
        const side = m => parents.filter(p => endpoints.get(p.id + ':' + g.id).to.has(String(m.memorial_id)))
        const [left, right] = g.members.map(side)
        if (left.length && right.length && mean(left) > mean(right)) g.members.reverse()
      }
    }
    row.sort((a,b) => center.get(a) - center.get(b))
    // Keep current couples intact and place a former partner on the side
    // of the person they married. Prioritize shared children in long chains.
    const former = [...crossLinks.values()].filter(e =>
      e.type === 'ex_spouse' && e.a.level === level && e.b.level === level)
    const common = e => [...e.a.children].filter(c => e.b.children.has(c)).length
    former.sort((a,b) => common(b) - common(a))
    const blocks = row.map(g => [g])
    for (const {a,b,source,target} of former) {
      const first = blocks.find(block => block.includes(a))
      const second = blocks.find(block => block.includes(b))
      if (first === second) continue
      const fits = (block, group, id, right) =>
        (right ? block.at(-1) : block[0]) === group &&
        String((right ? group.members.at(-1) : group.members[0]).memorial_id) === id
      // Two remarried people can both start on the same side of their
      // respective cards. Flip a free couple only, preserving ancestor order.
      const canPlace = (block, group, id, right) => fits(block,group,id,right) ||
        (block.length === 1 && group.parents.size < 2)
      const ab = canPlace(first,a,source,true) && canPlace(second,b,target,false)
      const ba = canPlace(second,b,target,true) && canPlace(first,a,source,false)
      if (!ab && !ba) continue
      const cost = right => Number(!fits(first,a,source,right)) + Number(!fits(second,b,target,!right))
      const leftFirst = ab && (!ba || cost(true) < cost(false) ||
        (cost(true) === cost(false) && blocks.indexOf(first) < blocks.indexOf(second)))
      if (!fits(first,a,source,leftFirst)) a.members.reverse()
      if (!fits(second,b,target,!leftFirst)) b.members.reverse()
      const pair = leftFirst ? [...first,...second] : [...second,...first]
      const weight = block => block.reduce((n,g) => n + g.parents.size * 3 + g.members.length, 0)
      const anchor = weight(first) >= weight(second) ? first : second
      blocks.splice(blocks.indexOf(anchor),1,pair)
      blocks.splice(blocks.indexOf(anchor === first ? second : first),1)
    }
    blocks.flat().forEach((g,i) => rank.set(g,i))
  }
  ordered.sort((a,b) => a.level - b.level || rank.get(a) - rank.get(b))
  const root = byPerson.get(String(root_id)) || ordered[0]
  return { ordered, byPerson, root, endpoints, crossLinks: [...crossLinks.values()] }
}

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
  const rows = new Map()
  for (const group of model.ordered) {
    if (!visible.has(group)) continue
    if (!rows.has(group.level)) rows.set(group.level, [])
    rows.get(group.level).push(group)
  }
  const positions = new Map(), lines = []
  const levels = [...rows.keys()].sort((a, b) => b - a)
  const widthOf = g => g.members.length * 144 + 22
  const width = Math.max(0, ...[...rows.values()].map(row => row.reduce((sum, g) => sum + widthOf(g), 0))) + 36
  let height = 32
  for (const level of levels) {
    const rowHeight = Math.max(174, rowHeights.get(level) || 0)
    const y = height + rowHeight / 2
    height += rowHeight + 48
    const row = rows.get(level)
    let space = row.reduce((sum, g) => sum + widthOf(g), 0)
    let left = 18
    let idealLeft = (width - space) / 2
    for (const g of row) {
      const w = widthOf(g)
      const children = folded.has(g.id) ? [] : [...g.children].map(c => positions.get(c)).filter(Boolean)
      const desired = children.length
        ? (Math.min(...children.map(p => p.x)) + Math.max(...children.map(p => p.x))) / 2
        : idealLeft + w / 2
      const x = Math.max(left + w / 2, Math.min(width - 18 - space + w / 2, desired))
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
      left = x + w / 2
      space -= w
      idealLeft += w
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
