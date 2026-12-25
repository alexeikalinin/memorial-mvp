import test from 'node:test'
import assert from 'node:assert/strict'
import { buildOak, compactName, initialOakFolds, layoutOak, lifeYears, revealOak } from '../src/utils/familyOak.js'

function graph(count, edges, root_id = 1) {
  return buildOak({ nodes: Array.from({ length: count }, (_, i) => ({ memorial_id: i + 1 })),
    edges: edges.map(([source, target, type]) => ({ source, target, type })), root_id })
}

test('compact labels retain surname, initials and only documented dates', () => {
  assert.equal(compactName('Калинин Александр Николаевич'), 'Калинин А.Н.')
  assert.equal(compactName('Калинина Н.И. (Соколова)'), 'Калинина Н.И.')
  assert.equal(compactName('Anna Mary Smith'), 'Smith A.M.')
  assert.equal(compactName('Лев'), 'Лев')
  assert.equal(lifeYears({ birth_year: 1919, death_year: 1998 }), '1919–1998')
  assert.equal(lifeYears({ birth_year: 1990 }), '1990')
  assert.equal(lifeYears({ death_year: 2000 }), '?–2000')
  assert.equal(lifeYears({}), '')
})

test('inverse edges are deduplicated and ancestors are below children', () => {
  const model = graph(3, [[1,2,'spouse'],[2,1,'spouse'],[1,3,'child'],[3,1,'parent'],[3,2,'parent']])
  const open = layoutOak(model, new Set())
  assert.equal(open.lines.length, 1)
  assert.equal(open.positions.size, 2)
  assert.ok(open.positions.get(model.root).y > open.positions.get(model.byPerson.get('3')).y)
  const closed = layoutOak(model, new Set(['1']))
  assert.equal(closed.count, 2)
  assert.equal(closed.positions.get(model.root).hidden, 1)
})

test('shared child stays visible through another parent, no implied marriage', () => {
  const model = graph(4, [[1,3,'child'],[3,2,'adoptive_parent'],[4,3,'step_parent']])
  assert.equal(model.ordered.length, 4)
  assert.equal(layoutOak(model, new Set(['1'])).count, 4)
  assert.equal(layoutOak(model, new Set(['1','2'])).count, 2)
  const found = revealOak(model.byPerson.get('4'), new Set(['1','2','3']))
  assert.equal(layoutOak(model, found).count, 4)
})

test('ambiguous partners and other links stay independent, invalid edges ignored', () => {
  const model = graph(6, [[1,2,'spouse'],[1,3,'partner'],[1,4,'ex_spouse'],[1,5,'sibling'],[5,6,'custom'],[99,1,'child']])
  const layout = layoutOak(model, new Set())
  assert.equal(layout.positions.size, 6)
  assert.equal(layout.lines.length, 5)
})

test('98 profiles in five generations keep a readable focal branch and separate cards', () => {
  const edges = []
  let id = 0
  function branch(level, parent) {
    const a = ++id
    if (parent) edges.push([parent,a,'child'])
    if (level === 4) return
    edges.push([a,++id,'spouse'])
    for (let i=0; i<(level < 2 ? 3 : 2); i++) branch(level+1,a)
  }
  branch(0)
  assert.equal(id, 98)
  const model = graph(id, edges)
  const folds = initialOakFolds(model)
  assert.equal(layoutOak(model, folds).count, 22)
  const full = layoutOak(model, new Set())
  assert.equal(full.count, 98)
  for (const [a, p] of full.positions) for (const [b, q] of full.positions) {
    if (a !== b && p.y === q.y) assert.ok(Math.abs(p.x-q.x) >= 72*(a.members.length+b.members.length))
  }
  const last = model.byPerson.get('98')
  assert.ok(layoutOak(model, revealOak(last, folds)).positions.has(last))
})

test('one known parent attaches to their own portrait, not both spouses', () => {
  const model = graph(3, [[1,2,'spouse'],[2,3,'child']])
  const layout = layoutOak(model, new Set())
  const start = layout.positions.get(model.root).x + 72
  assert.ok(layout.lines[0].d.startsWith('M' + start + ' '))
})

test('wrapped names expand their generation without covering neighbouring rows', () => {
  const model = graph(3, [[1,2,'child'],[2,3,'child']])
  const base = layoutOak(model, new Set())
  const tall = layoutOak(model, new Set(), new Map([[1, 260]]))
  const [parent, child, grandchild] = model.ordered.map(group => tall.positions.get(group))
  assert.equal(child.bottom - child.top, 260)
  assert.ok(child.top > grandchild.bottom)
  assert.ok(parent.top > child.bottom)
  assert.equal(tall.height - base.height, 260 - 174)
})

test('couple joins two sibling groups at their boundary regardless of edge order', () => {
  const edges = [[1,4,'child'],[2,3,'child'],[4,3,'spouse'],[1,5,'child'],[2,6,'child'],[2,7,'child'],[6,8,'child'],[4,9,'child']]
  for (const links of [edges, edges.slice().reverse()]) {
    const model = graph(9,links)
    const layout = layoutOak(model,new Set())
    const group = id => model.byPerson.get(String(id))
    const x = id => layout.positions.get(group(id)).x
    assert.ok(x(5)<x(4) && x(3)<Math.min(x(6),x(7)))
    assert.deepEqual(group(4).members.map(m=>m.memorial_id),[4,3])
    assert.ok(x(9)<x(8))
  }
})

test('remarried parents face each other, keeping both partners and the common child', () => {
  const edges = [[1,2,'spouse'],[3,4,'spouse'],[1,3,'ex_spouse'],[3,1,'ex_spouse'],
    [1,6,'child'],[3,6,'child'],[5,7,'child']]
  for (const links of [edges, edges.slice().reverse()]) {
    const model = graph(7,links)
    const layout = layoutOak(model,new Set())
    const first = model.byPerson.get('1'), second = model.byPerson.get('3')
    assert.equal(first,model.byPerson.get('2'))
    assert.equal(second,model.byPerson.get('4'))
    assert.equal(layout.unions.length,1)
    assert.equal(layout.unions[0].former,true)
    assert.equal(layout.unions[0].y,layout.positions.get(first).y)
    assert.equal(model.byPerson.get('6').parents.size,2)
    assert.equal(layout.count,7)
  }
})

test('co-parents without a recorded relationship have no heart', () => {
  const model = graph(3, [[1,3,'child'],[2,3,'child']])
  assert.equal(layoutOak(model,new Set()).unions.length,0)
  assert.equal(model.ordered.length,3)
})

import { mergeBranch } from '../src/utils/familyOak.js'
test('overlapping branches keep root, generation and distinct neighbors on retry', () => {
  const node = (memorial_id, generation, neighbor_count) => ({ memorial_id, generation, neighbor_count })
  const edge = (source, target) => ({ source, target, type: 'parent' })
  const root = { root_id: 1, nodes: [node(1,0,1),node(2,-1,2)], edges: [edge(1,2)] }
  const next = { root_id: 2, nodes: [node(1,1,1),node(2,0,2),node(3,-1,2)], edges: [edge(1,2),edge(2,3)] }
  const merged = mergeBranch(root, next)
  assert.deepEqual(mergeBranch(merged, next), merged)
  assert.equal(merged.root_id, 1)
  assert.deepEqual(merged.nodes.map(n => [n.generation, n.has_more]), [[0,false],[-1,false],[-2,true]])
})

test('siblings with their own spouses face each other at a branch boundary regardless of request order', () => {
  // Siblings 5 and 6 share parents, 6's partner also joins another branch.
  const links = [[1,2,'spouse'],[3,4,'spouse'],[1,5,'child'],[2,5,'child'],[1,6,'child'],
    [2,6,'child'],[5,7,'spouse'],[6,8,'spouse'],[3,8,'child'],[4,8,'child'],[3,9,'child'],[9,10,'spouse']]
  const nodes = Array.from({length:10},(_,i)=>({memorial_id:i+1}))
  const edges = links.map(([source,target,type])=>({source,target,type}))
  for (const reverse of [false,true]) {
    const model = buildOak({nodes: reverse ? [...nodes].reverse() : nodes,
      edges: reverse ? [...edges].reverse() : edges, root_id:6})
    assert.deepEqual(model.ordered.filter(g=>g.level===1).flatMap(g=>g.members.map(m=>m.memorial_id)),
      [7,5,6,8,9,10])
  }
})

test('manual order never changes relationships or introduces hidden IDs', () => {
  const nodes = [1,2,3,4,5,6].map(memorial_id=>({memorial_id}))
  const edges = [2,3,4,5].map(target=>({source:1,target,type:'child'}))
  edges.push({source:2,target:6,type:'spouse'})
  const ids = rows => buildOak({nodes,edges,root_id:1},rows).ordered.map(g=>g.members.map(m=>m.memorial_id))
  assert.deepEqual(ids([['2','99','6','5']]),[[1],[2,6],[4],[3],[5]])
  assert.deepEqual(ids([['5','1','2']]),ids())
  assert.deepEqual(ids([null,{},['-3','99']]),ids())
})

function joinedFamilies(n) {
  // Each couple joins two parent branches. Co-parent links in the next
  // generation connect the families into a single graph.
  const nodes = Array.from({length:5*n-1},(_,i)=>({memorial_id:i+1}))
  const edges = []
  const link = (source,target,type='child') => edges.push({source,target,type})
  for (let i=1; i<=n; i++) {
    link(i,2*n+i)
    link(n+i,3*n+i)
    link(2*n+i,3*n+i,'spouse')
    if (i<n) {
      link(2*n+i,4*n+i)
      link(2*n+i+1,4*n+i)
    }
  }
  return {nodes,edges,root_id:1}
}

test('growing interleaved families uncross parent links without overriding saved rows', () => {
  for (const n of [3,20,100,200]) {
    const tree = joinedFamilies(n)
    const parentIds = model => model.ordered.filter(g=>g.level===0).map(g=>Number(g.id))
    const model = buildOak(tree)
    const order = parentIds(model)
    const targets = model.ordered.filter(g=>g.level===1)
      .flatMap(g=>g.members.map(m=>m.memorial_id))
    // Increasing target positions mean no parent lines cross.
    assert.deepEqual(order.map(id=>2*n+id), targets)
    assert.deepEqual(parentIds(buildOak({...tree,nodes:[...tree.nodes].reverse(),
      edges:[...tree.edges].reverse()})),order)
    const manual = Array.from({length:2*n},(_,i)=>i+1)
    assert.deepEqual(parentIds(buildOak(tree,[manual])), manual)
  }
})
