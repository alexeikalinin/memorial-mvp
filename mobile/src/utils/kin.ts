import {websitePath} from "../navigation/links";
export const visibility = {
  private: ["Закрыто", "Страницу видят только участники с доступом."],
  code: [
    "По коду",
    "Код покажет краткую карточку для заявки. Содержимое страницы останется закрытым.",
  ],
  search: [
    "В поиске",
    "Пользователи увидят имя, прежнюю фамилию, годы жизни и город. Для публикации в поиске укажите дату ухода.",
  ],
  public: [
    "Публично",
    "Страницу можно открыть по ссылке без заявки. Для поиска по имени нужна дата ухода.",
  ],
} as const;
export const relationships = {
  sibling: "Брат или сестра",
  parent: "Родитель",
  child: "Сын или дочь",
  spouse: "Супруг или супруга",
} as const;
export const roles = { viewer: "Только просмотр", editor: "Редактирование" } as const;
export type KinRole = keyof typeof roles | null;
export type KinRelation = keyof typeof relationships;
export type KinSettings = {
  mode: keyof typeof visibility;
  town: string | null;
  code: string | null;
  qr: string | null;
  link: string | null;
};
export type KinPerson = { id: number; name: string };
export type Privacy = {
  is_public: boolean;
  listed: boolean;
  town: string;
  allow_signs?: boolean;
  allow_chat?: boolean;
  allow_family_context?: boolean;
  allow_access: boolean;
  allow_family: boolean;
  allow_memories: boolean;
};
export type CenterItem = {
  kind: "kin"|"access"|"family"|"transfer"|"memory";
  id: number;
  mid: number;
  title: string;
  detail: string;
  incoming: boolean;
  role?: string | null;
  relationship?: string | null;
};
export type KinResult = KinPerson & {
  allow_access?: boolean;
  allow_family?: boolean;
  allow_memories?: boolean;
  birth_year: number | null;
  death_year: number | null;
  maiden_name: string | null;
  town: string | null;
  is_public: boolean;
  owned: boolean;
};
export type KinProposal = {
  source_id: number | null;
  target_id: number;
  relationship_type: KinRelation | null;
  role: KinRole;
  message: string;
  code?: string;
};
export type KinRequest = {
  id: number;
  incoming: boolean;
  source: KinPerson | null;
  target: KinPerson;
  sender: string;
  relationship_type: KinRelation | null;
  role: KinRole;
  message: string | null;
  status: "pending" | "accepted" | "rejected" | "cancelled";
  linked: boolean;
  blocked?: boolean;
  can_open?: boolean;
  awaiting_access?: boolean;
  granted: KinRole;
};
export function kinCode(raw: string) {
  let value = raw.trim();
  if (/^https?:/i.test(value)) {
    try {
      const url = new URL(value);
      if (websitePath(url)?.replace(/\/$/,"") !== "/kin") return null;
      value = url.hash.slice(1);
    } catch { return null; }
  }
  value = value.toUpperCase();
  return /^VSP(?:-[A-Z0-9]{4}){4}$/.test(value) ? value : null;
}
export function kinDetails(row: KinResult) {
  const years =
    row.birth_year && row.death_year
      ? row.birth_year + " – " + row.death_year
      : row.birth_year
        ? "Род. " + row.birth_year
        : row.death_year
          ? "Уход в " + row.death_year
          : "";
  return [row.maiden_name, years, row.town].filter(Boolean).join(" · ");
}
