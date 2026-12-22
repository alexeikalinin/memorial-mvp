import type { Relationship, RelativeProfile } from "../api/client";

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

export function groupRelatives(links: Relationship[], profiles: RelativeProfile[]) {
  const byId = new Map(profiles.map(profile => [profile.memorial_id, profile]));
  const groups = sections.map(([title]) => ({ title, people: [] as ReturnType<typeof relative>[] }));
  function relative(link: Relationship) {
    const profile = byId.get(link.related_memorial_id);
    const { birth_year: birth, death_year: death, gender } = profile ?? {};
    const role = roles[link.relationship_type]?.[gender === "male" ? 1 : gender === "female" ? 2 : 0];
    const fullName = link.related_memorial_name?.trim();
    const type = link.relationship_type;
    const heart = type === "ex_spouse" ? "heart-broken" as const
      : type === "spouse" || type === "partner" ? "heart" as const : null;
    return {
      key: link.id,
      heart,
      deceased: typeof death === "number" && Number.isInteger(death) && death > 0,
      id: link.related_memorial_id,
      fullName: fullName || "Страница родственника",
      initials: fullName?.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("").toUpperCase() || "?",
      label: link.custom_label?.trim() || role || "Близкий человек",
      years: birth && death ? `${birth} – ${death}` : birth ? `Род. ${birth}` : death ? `Ум. ${death}` : "",
      hasMore: profile?.has_more === true,
      photo: profile?.avatar_photo_id || profile?.cover_photo_id,
      // Preserve the saved crop. Only an automatically chosen photo needs the media-specific URL.
      automaticPhoto: !profile?.cover_photo_id && !profile?.portrait_settings?.avatar?.media_id
        ? profile?.avatar_photo_id ?? undefined : undefined,
    };
  }
  // The relationships endpoint alone decides which links may be shown.
  for (const link of links) {
    const index = sections.findIndex(([, ...types]) => types.includes(link.relationship_type));
    groups[index < 0 ? groups.length - 1 : index].people.push(relative(link));
  }
  return groups.filter(group => group.people.length);
}
