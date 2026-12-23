import type { FamilyEdge, Relationship, RelativeProfile } from "../api/client";

const sections = [
  ["Родители", "parent", "step_parent", "adoptive_parent"],
  ["Супруги и партнёры", "spouse", "partner", "ex_spouse"],
  ["Дети", "child", "step_child", "adoptive_child"],
  ["Братья и сёстры", "sibling", "half_sibling"],
  ["Бабушки и дедушки", "grandparent"],
  ["Внуки", "grandchild"],
  ["Другие близкие"],
];

const roles: Record<string, [string, string, string]> = {
  parent: ["Родитель", "Отец", "Мать"],
  child: ["Ребёнок", "Сын", "Дочь"],
  spouse: ["Супруг / супруга", "Муж", "Жена"],
  sibling: ["Брат / сестра", "Брат", "Сестра"],
  grandparent: ["Бабушка / дедушка", "Дедушка", "Бабушка"],
  grandchild: ["Внук / внучка", "Внук", "Внучка"],
  step_parent: ["Отчим / мачеха", "Отчим", "Мачеха"],
  step_child: ["Пасынок / падчерица", "Пасынок", "Падчерица"],
  adoptive_parent: ["Приёмный родитель", "Приёмный отец", "Приёмная мать"],
  adoptive_child: ["Приёмный ребёнок", "Приёмный сын", "Приёмная дочь"],
  half_sibling: ["Неполнородный брат / сестра", "Неполнородный брат", "Неполнородная сестра"],
  partner: ["Партнёр", "Партнёр", "Партнёрша"],
  ex_spouse: ["Бывший супруг / супруга", "Бывший муж", "Бывшая жена"],
};

const reverse: Record<string, string> = {
  parent: "child", child: "parent", step_parent: "step_child", step_child: "step_parent",
  adoptive_parent: "adoptive_child", adoptive_child: "adoptive_parent",
  grandparent: "grandchild", grandchild: "grandparent",
};

export function roleLabel(type: string, gender?: RelativeProfile["gender"]) {
  return roles[type]?.[gender === "male" ? 1 : gender === "female" ? 2 : 0];
}

export function reverseRole(type: string) {
  return reverse[type] ?? type;
}

// Both directions can occur in full-tree. Never display second-degree edges or hidden nodes.
export function branchLinks(id: number, nodes: RelativeProfile[], edges: FamilyEdge[]): Relationship[] {
  const visible = new Map(nodes.map(node => [node.memorial_id, node]));
  const direct = new Map<number, Relationship>();
  for (const edge of edges) {
    const forward = edge.source === id;
    if (!forward && edge.target !== id) continue;
    const other = forward ? edge.target : edge.source;
    const node = visible.get(other);
    if (!node || other === id || (!forward && direct.has(other))) continue;
    direct.set(other, {
      id: other, related_memorial_id: other, related_memorial_name: node.name,
      relationship_type: forward ? edge.type : reverseRole(edge.type),
      custom_label: edge.label,
    });
  }
  return [...direct.values()];
}

export function groupRelatives(links: Relationship[], profiles: RelativeProfile[]) {
  const byId = new Map(profiles.map(profile => [profile.memorial_id, profile]));
  const groups = sections.map(([title]) => ({ title, people: [] as ReturnType<typeof relative>[] }));
  function relative(link: Relationship) {
    const profile = byId.get(link.related_memorial_id);
    const { birth_year: birth, death_year: death, gender } = profile ?? {};
    const role = roleLabel(link.relationship_type, gender);
    const fullName = link.related_memorial_name?.trim();
    const type = link.relationship_type;
    const heart = type === "ex_spouse" ? "heart-broken" as const
      : type === "spouse" || type === "partner" ? "heart" as const : null;
    return {
      key: link.id,
      type,
      heart,
      deceased: typeof death === "number" && Number.isInteger(death) && death > 0,
      id: link.related_memorial_id,
      fullName: fullName || "Страница родственника",
      initials: fullName?.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("").toUpperCase() || "?",
      label: link.custom_label?.trim() || role || "Близкий человек",
      years: birth && death ? `${birth} – ${death}` : birth ? `Род. ${birth}` : death ? `Ум. ${death}` : "",
      isCard: profile?.is_card === true || link.related_memorial_id < 0,
      hasMore: profile?.has_more === true,
      portraitVersion: JSON.stringify([profile?.avatar_photo_id, profile?.cover_photo_id, profile?.portrait_settings]),
      photo: profile?.avatar_photo_id || profile?.cover_photo_id,
      // Preserve the saved crop. Only an automatically chosen photo needs the media-specific URL.
      automaticPhoto: !profile?.cover_photo_id && !profile?.portrait_settings?.avatar?.media_id
        ? profile?.avatar_photo_id ?? undefined : undefined,
    };
  }
  // Render only the direct relationships returned by the server.
  for (const link of links) {
    const index = sections.findIndex(([, ...types]) => types.includes(link.relationship_type));
    groups[index < 0 ? groups.length - 1 : index].people.push(relative(link));
  }
  return groups.filter(group => group.people.length);
}

// A one-hop graph does not establish a generation for arbitrary custom links.
const generations = [
  ["Бабушки и дедушки", "grandparent"],
  ["Родители", "parent", "step_parent", "adoptive_parent"],
  ["Одно поколение", "spouse", "partner", "ex_spouse", "sibling", "half_sibling"],
  ["Дети", "child", "step_child", "adoptive_child"],
  ["Внуки", "grandchild"],
  ["Другие близкие"],
];

export function familyGenerations(links: Relationship[], profiles: RelativeProfile[], focus: { id: number; name: string }) {
  const members = groupRelatives(links, profiles).flatMap(group => group.people);
  const center = groupRelatives([{
    id: focus.id, related_memorial_id: focus.id, related_memorial_name: focus.name,
    relationship_type: "focus", custom_label: "В центре дерева",
  }], profiles)[0].people[0];
  const rows = generations.map(([title]) => ({ title, people: [] as typeof members }));
  rows[2].people.push(center);
  for (const person of members) {
    if (person.id === focus.id) continue;
    const index = generations.findIndex(([, ...types]) => types.includes(person.type));
    rows[index < 0 ? rows.length - 1 : index].people.push(person);
  }
  return rows.filter(row => row.people.length);
}
