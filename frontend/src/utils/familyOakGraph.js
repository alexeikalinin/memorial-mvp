import { relationshipDepth } from './familyTreeRelationshipDepth.js'

const parentTypes = new Set(['parent', 'step_parent', 'adoptive_parent'])
const childTypes = new Set(['child', 'step_child', 'adoptive_child'])
const coupleTypes = new Set(['spouse', 'partner'])

// Only unambiguous current couples share a frame. Parenthood alone never implies marriage.
export function buildOak({ nodes, edges, root_id }, oakRows) {
  // The API may return the same tree in a different order after expanding
  // a branch. IDs, including negative private card IDs, are stable.
  nodes = [...nodes].sort((a,b) => a.memorial_id - b.memorial_id)
  edges = [...edges].sort((a,b) => a.source - b.source || a.target - b.target ||
    (a.type === b.type ? 0 : a.type < b.type ? -1 : 1))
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
  // A label-only relationship does not establish a generation.
  const known = new Set([String(root_id)])
  for (const { source, target, type } of links) {
    if (type !== 'custom') { known.add(source); known.add(target) }
  }
  const byPerson = new Map(), groups = []
  for (const [id, person] of records) {
    if (byPerson.has(id)) continue
    const group = { id, level: known.has(id) ? levels[id] : Infinity, members: [person], parents: new Set(), children: new Set() }
    const matches = partners.get(id)
    const [other] = matches
    if (matches.size === 1 && partners.get(other).size === 1) {
      group.members.push(records.get(other))
      byPerson.set(other, group)
    }
    byPerson.set(id, group)
    groups.push(group)
  }
  const crossLinks = new Map(), endpoints = new Map(), childrenByParent = new Map()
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
      const parentId = parent === a ? source : target, childId = parent === a ? target : source
      edge.from.add(parentId)
      edge.to.add(childId)
      if (!childrenByParent.has(parentId)) childrenByParent.set(parentId, new Set())
      childrenByParent.get(parentId).add(childId)
    } else {
      const key = [source, target].sort().join(':')
      crossLinks.set(key, { a, b, type, source, target })
    }
  }
  const siblingLinks = new Map()
  function addSiblings(source, target) {
    const a = byPerson.get(source), b = byPerson.get(target)
    if (a === b || a.level !== b.level) return
    const key = [source,target].sort().join(':')
    if (!siblingLinks.has(key)) siblingLinks.set(key, {a,b,source,target})
  }
  for (const link of links) {
    if (link.type === 'sibling' || link.type === 'half_sibling') addSiblings(link.source, link.target)
  }
  // A couple's children may be step-siblings. Only infer siblings from
  // the same recorded parent, never from the couple's shared card.
  for (const children of childrenByParent.values()) {
    const ids = [...children]
    for (let i = 1; i < ids.length; i++) addSiblings(ids[i-1], ids[i])
  }
  const ordered = groups.slice().sort((a, b) => a.level - b.level)
  // Order each generation by its parents, with couples joining two
  // branches at their shared boundary. Keep this order when branches fold.
  const rank = new Map(), layers = []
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
    // Keep siblings on facing edges of adjacent cards, spouses outside.
    // A family joining two parent branches keeps its established orientation.
    const siblings = [...siblingLinks.values()].filter(e => e.a.level === level)
    for (const {a,b,source,target} of [...former, ...siblings]) {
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
    layers.push(blocks)
    const natural = blocks.flat()
    natural.forEach((g,i) => rank.set(g,i))
  }
  reduceCrossings(layers, rank, endpoints)
  ordered.sort((a,b) => a.level - b.level || rank.get(a) - rank.get(b))
  applyOakRows(ordered, byPerson, oakRows)
  const root = byPerson.get(String(root_id)) || ordered[0]
  return { ordered, byPerson, root, endpoints, crossLinks: [...crossLinks.values()] }
}


// Try ordering whole family blocks by their neighbours in both directions.
// Keep the first layout on ties so unaffected trees do not jump on reload.
function reduceCrossings(layers, rank, endpoints) {
  const bands = []
  for (const row of layers) {
    const edges = []
    for (const parent of row.flat()) for (const child of parent.children) {
      if (child.level !== parent.level + 1) continue
      const {from, to} = endpoints.get(parent.id + ':' + child.id)
      // Reserve three slots per group: left portrait, centre and right portrait.
      const slot = (g, ids) => g.members.length === 1 || ids.size > 1 ? 2 :
        ids.has(String(g.members[0].memorial_id)) ? 1 : 3
      edges.push({parent, child, start:slot(parent,from), end:slot(child,to)})
    }
    if (edges.length > 1) bands.push(edges)
  }
  function crossings() {
    let total = 0
    for (const edges of bands) {
      const lines = edges.map(e => [rank.get(e.parent)*3 + e.start, rank.get(e.child)*3 + e.end])
      lines.sort((a,b) => a[0]-b[0] || a[1]-b[1])
      // Count inversions in O(E log V). Lines sharing either endpoint do not cross.
      const counts = new Uint32Array(1 + lines.reduce((max,line) => Math.max(max,line[1]),0))
      lines.forEach(([,x],seen) => {
        total += seen
        for (let i=x; i>0; i-=i&-i) total -= counts[i]
        for (let i=x; i<counts.length; i+=i&-i) counts[i]++
      })
    }
    return total
  }
  let best = crossings()
  if (!best) return
  let saved = new Map(rank)
  for (let sweep=0; sweep<4 && best; sweep++) {
    const upwards = sweep % 2 === 0
    for (const row of upwards ? [...layers].reverse() : layers) {
      if (row.length < 2) continue
      const score = new Map()
      for (const block of row) {
        let sum = 0, count = 0
        for (const g of block) for (const other of upwards ? g.children : g.parents) {
          if (Math.abs(g.level-other.level) !== 1) continue
          sum += rank.get(other)
          count++
        }
        if (count) score.set(block,sum/count)
      }
      // Unconnected blocks keep their slots.
      const next = [...score.keys()].sort((a,b) => score.get(a)-score.get(b))
      let index = 0, position = 0
      for (let i=0; i<row.length; i++) {
        if (score.has(row[i])) row[i] = next[index++]
        for (const group of row[i]) rank.set(group,position++)
      }
    }
    const cost = crossings()
    if (cost < best) { best = cost; saved = new Map(rank) }
  }
  saved.forEach((value,group) => rank.set(group,value))
}

// A saved layout can reorder known groups, never add people, move between
// generations or separate couples. Leave new and private groups in place.
function applyOakRows(ordered, byPerson, oakRows) {
  if (!Array.isArray(oakRows)) return
  const used = new Set()
  for (const ids of oakRows) {
    if (!Array.isArray(ids)) continue
    const groups = new Set()
    for (const id of ids) {
      if (!['string','number'].includes(typeof id) || !/^[1-9]\d*$/.test(String(id))) continue
      const group = byPerson.get(String(id))
      if (group) groups.add(group)
    }
    const row = [...groups]
    if (row.length < 2 || row.some(g => g.level !== row[0].level || used.has(g))) continue
    let index = 0
    ordered.forEach((g,i) => {
      if (!groups.has(g)) return
      used.add(g)
      ordered[i] = row[index++]
    })
  }
}

// Use identical attachment and spacing rules at each platform's card size.
export function oakColumns(ordered, folded, pitch, gap) {
  const rows = new Map()
  for (const group of ordered) {
    if (!rows.has(group.level)) rows.set(group.level, [])
    rows.get(group.level).push(group)
  }
  const widthOf = g => g.members.length * pitch + gap
  const rowWidth = row => row.reduce((sum,g) => sum + widthOf(g), 0)
  const width = Math.max(0, ...[...rows.values()].map(rowWidth))
  const centers = new Map()
  for (const row of [...rows.values()].reverse()) {
    let space = rowWidth(row), left = 0, idealLeft = (width - space) / 2
    for (const g of row) {
      const w = widthOf(g)
      const xs = folded.has(g.id) ? [] : [...g.children].filter(c => centers.has(c)).map(c => centers.get(c))
      const desired = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : idealLeft + w / 2
      const x = Math.max(left + w / 2, Math.min(width - space + w / 2, desired))
      centers.set(g, x)
      left = x + w / 2
      space -= w
      idealLeft += w
    }
  }
  return { width, centers, rows }
}
