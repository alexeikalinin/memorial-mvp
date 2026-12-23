import type { FamilyEdge, RelativeProfile } from "../api/client";
import { branchLinks, groupRelatives, roleLabel, reverseRole } from "./relatives";

export type Graph = { nodes: RelativeProfile[]; edges: FamilyEdge[] };
export type Member = ReturnType<typeof groupRelatives>[number]["people"][number];
const direction: Record<string, number> = {
  parent: -1, step_parent: -1, adoptive_parent: -1, grandparent: -2,
  child: 1, step_child: 1, adoptive_child: 1, grandchild: 2,
  spouse: 0, partner: 0, sibling: 0, half_sibling: 0, ex_spouse: 0,
};
const couple = (type: string) => type === "partner" || type === "spouse";

// A branch response uses generations relative to its own origin. Keep only the
// connected component and recompute levels after joining, never append rows.
export function joinOak(root: number, part: Graph, previous?: Graph): Graph {
  const people = new Map(previous?.nodes.map(n => [n.memorial_id, n]));
  const valid = new Set(part.nodes.map(n => n.memorial_id));
  for (const n of part.nodes) people.set(n.memorial_id, n);
  const links = new Map<string, FamilyEdge>();
  const neighbors = new Map<number, Set<number>>();
  for (const edge of [...previous?.edges ?? [], ...part.edges.filter(e => valid.has(e.source) && valid.has(e.target))]) {
    const { source: a, target: b, type } = edge;
    if (a === b) continue;
    const key = [Math.min(a,b), Math.max(a,b), type].join(":");
    links.set(key, edge);
    for (const [from,to] of [[a,b],[b,a]]) {
      if (!neighbors.has(from)) neighbors.set(from, new Set());
      neighbors.get(from)!.add(to);
    }
  }
  const visible = new Set(people.has(root) ? [root] : []);
  for (const id of visible) for (const next of neighbors.get(id) ?? []) visible.add(next);
  const nodes = [...visible].map(id => {
    const node = people.get(id)!;
    return { ...node, has_more: node.neighbor_count == null ? node.has_more
      : node.neighbor_count > (neighbors.get(id)?.size ?? 0) };
  });
  return { nodes, edges: [...links.values()].filter(e => visible.has(e.source) && visible.has(e.target)) };
}

function levelsFor(graph: Graph, root: number) {
  const next = new Map(graph.nodes.map(n => [n.memorial_id, [] as [number, number][]]));
  for (const {source, target, type} of graph.edges) {
    if (!Object.hasOwn(direction, type)) continue;
    next.get(source)?.push([target, direction[type]]);
    next.get(target)?.push([source, -direction[type]]);
  }
  const levels = new Map([[root, 0]]);
  for (const [id, level] of levels) {
    for (const [other, delta] of next.get(id) ?? []) {
      if (!levels.has(other)) levels.set(other, level + delta);
    }
  }
  return levels;
}

export const tileWidth = 108, tileHeight = 126, rowStep = 169;
type Spot = { x: number; y: number; person: Member };
type Bridge = { x1: number; y1: number; x2: number; y2: number; type: string };
const title = (level: number) => ({
  [-2]: "Поколение бабушек и дедушек", [-1]: "Поколение родителей", 0: "Одно поколение",
  1: "Поколение детей", 2: "Поколение внуков",
}[level] ?? (Number.isFinite(level) ? (level < 0 ? "Старшие" : "Младшие") + " · " + Math.abs(level) : "Другие близкие"));

// Only describe a path of recorded links. A partner's child is not necessarily
// this person's child, and two parents may have never been married.
function pathLabels(graph: Graph, focus: number) {
  const adjacency = new Map(graph.nodes.map(n => [n.memorial_id, [] as [number,string][]]));
  const gender = new Map(graph.nodes.map(n => [n.memorial_id, n.gender]));
  for (const {source,target,type,label} of graph.edges) {
    adjacency.get(source)?.push([target,label || roleLabel(type,gender.get(target)) || "Близкий человек"]);
    adjacency.get(target)?.push([source,label || roleLabel(reverseRole(type),gender.get(source)) || "Близкий человек"]);
  }
  const paths = new Map([[focus,""]]);
  for (const [id,path] of paths) {
    for (const [next,role] of adjacency.get(id) ?? []) {
      if (!paths.has(next)) paths.set(next,path ? path+" → "+role : role);
    }
  }
  return paths;
}

export function compactName(name:string) {
  const words = name.replace(/\([^)]*\)/g,"").trim().split(/\s+/);
  if (words.length < 2) return words[0] || name;
  const surname = /[а-яё]/i.test(words[0]) ? words.shift() : words.pop();
  return surname+" "+words.flatMap(w => w.split(".")).filter(Boolean).map(w => w[0].toUpperCase()+".").join("");
}

export function layoutOak(graph: Graph, focus: number) {
  const levels = levelsFor(graph, focus);
  const direct = new Map(branchLinks(focus, graph.nodes, graph.edges).map(link => [link.related_memorial_id, link]));
  const labels = pathLabels(graph,focus);
  const members = groupRelatives(graph.nodes.map(n => direct.get(n.memorial_id) ?? {
    id: n.memorial_id, related_memorial_id: n.memorial_id, related_memorial_name: n.name,
    relationship_type: "indirect", custom_label: n.memorial_id === focus ? "В центре дерева" : labels.get(n.memorial_id),
  }), graph.nodes).flatMap(g => g.people);
  const byId = new Map(members.map(p => [p.id, p]));
  const partners = new Map<number,Set<number>>();
  const parents = new Map<number,Set<number>>();
  const children = new Map<number,Set<number>>();
  const add = (map: Map<number,Set<number>>, a: number, b: number) => {
    if (!map.has(a)) map.set(a,new Set());
    map.get(a)!.add(b);
  };
  for (const {source:a,target:b,type} of graph.edges) {
    if (couple(type)) { add(partners,a,b); add(partners,b,a); }
    if (direction[type]) {
      const [parent,child] = direction[type] > 0 ? [a,b] : [b,a];
      add(parents,child,parent);
      add(children,parent,child);
    }
  }
  const mate = (id: number) => {
    const options = partners.get(id);
    if (options?.size !== 1) return;
    const [other] = options;
    if (partners.get(other)?.size === 1 && levels.get(other) === levels.get(id)) return other;
  };
  const rows = new Map<number,number[][]>();
  const placed = new Set<number>();
  for (const node of graph.nodes) {
    const id = node.memorial_id;
    if (placed.has(id)) continue;
    const other = mate(id);
    const group = other == null ? [id] : [id,other];
    group.forEach(i => placed.add(i));
    const level = levels.get(id) ?? Infinity;
    if (!rows.has(level)) rows.set(level,[]);
    rows.get(level)!.push(group);
  }
  const order = [...rows.keys()].sort((a,b) => a-b);
  // The oak grows from ancestors at the roots towards younger generations.
  // Keep the list in chronological generation order.
  const rowY = (index:number) => (order.length - 1 - index) * rowStep;
  const spots = new Map<number, Spot>();
  // Lay out the central row first, then align each family with its attachment
  // points in the adjacent row. Space unrelated families apart.
  const gap = 24, pitch = tileWidth + gap;
  for (const level of [...order].sort((a,b) => Math.abs(a)-Math.abs(b))) {
    const groups = rows.get(level)!.map(ids => {
      const adjacent = level < 0 ? children : parents;
      const anchors = ids.flatMap(id => [...adjacent.get(id) ?? []])
        .map(id => spots.get(id)?.x).filter((x): x is number => x !== undefined);
      const aim = anchors.length ? anchors.reduce((a,b) => a+b,0)/anchors.length : 0;
      return { ids, aim, width: ids.length * pitch };
    }).sort((a,b) => a.aim-b.aim);
    let cursor = -Infinity;
    const centers = groups.map(({aim,width}) => {
      const x = Math.max(aim,cursor+width/2);
      cursor = x + width/2;
      return x;
    });
    const shift = centers.reduce((sum,x,i) => sum + x - groups[i].aim,0)/centers.length;
    groups.forEach(({ids},i) => ids.forEach((id,j) => {
      const x = centers[i] - shift + (j-(ids.length-1)/2)*pitch;
      spots.set(id,{x,y: rowY(order.indexOf(level)),person: byId.get(id)!});
    }));
  }
  const points = [...spots.values()];
  const left = Math.min(...points.map(p => p.x)) - tileWidth/2;
  for (const p of points) p.x -= left;
  const bridges: Bridge[] = [];
  for (const [child, sources] of parents) {
    const to = spots.get(child)!;
    for (const id of sources) {
      const from = spots.get(id)!;
      const other = mate(id);
      const paired = other != null && sources.has(other);
      if (paired && other < id) continue;
      bridges.push({ x1: paired ? (from.x + spots.get(other)!.x)/2 : from.x,
        y1: from.y + (paired ? tileHeight/2 : 0), x2: to.x, y2: to.y + tileHeight, type: "descent" });
    }
  }
  const seen = new Set<string>();
  for (const {source:a,target:b,type} of graph.edges) {
    if (direction[type]) continue;
    const key = [Math.min(a,b),Math.max(a,b)].join(":");
    if (seen.has(key)) continue;
    seen.add(key);
    if (type.includes("sibling") && [...parents.get(a) ?? []].some(id => parents.get(b)?.has(id))) continue;
    const from = spots.get(a)!, to = spots.get(b)!;
    bridges.push({x1:from.x, x2:to.x, y1:from.y+tileHeight/2, y2:to.y+tileHeight/2,
      type: couple(type) ? "heart" : type === "ex_spouse" ? "heart-broken" : "other"});
  }
  return { points, bridges, center: spots.get(focus)!, width: Math.max(...points.map(p => p.x))+tileWidth/2,
    height: (order.length-1)*rowStep+tileHeight,
    rows: order.map((level,i) => ({title:title(level), people:points.filter(p => p.y===rowY(i)).map(p => p.person)})) };
}

// The canvas has half a viewport of scroll padding on each side. Prefer the
// selected couple, but don't push another visible person off-screen for padding.
export function oakOffset(tree: ReturnType<typeof layoutOak>, viewport: number) {
  const focus = tree.center;
  const pair = tree.bridges.find(l => l.type === "heart" && l.y1 === focus.y+tileHeight/2 &&
    l.y1 === l.y2 && Math.abs(l.x1-l.x2) < 2*tileWidth && [l.x1,l.x2].includes(focus.x));
  const target = pair ? (pair.x1+pair.x2)/2 : focus.x;
  if (tree.width <= viewport) return tree.width/2;
  const margin = Math.max(0,viewport/2-6);
  return Math.min(tree.width-margin,Math.max(margin,target));
}
