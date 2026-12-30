import type { Privacy } from "./kin";

export const modes = [
  ["public","Публичный","Страницу можно найти по имени и открыть без приглашения. Для поиска укажите дату ухода."],
  ["link","По ссылке","Любой, у кого есть ссылка, номер или QR-код, может посмотреть страницу. В поиске её нет."],
  ["private","Закрытый","В поиске страницы нет. Ссылка не открывает материалы без разрешения владельца."],
] as const;
export type Visibility = typeof modes[number][0];
export function visibilityOf(p:Pick<Privacy,"is_public"|"listed">): Visibility {
  return p.is_public ? p.listed ? "public" : "link" : "private";
}
export function withVisibility(p:Privacy, mode:Visibility):Privacy {
  return {...p,is_public:mode!=="private",listed:mode==="public"};
}

/** A save in one section must not undo changes made in another section on a second device. */
export function changedPrivacy(saved:Privacy,draft:Privacy,latest:Privacy):Privacy {
  const update={...latest};
  for (const key of ["allow_access","allow_family","allow_memories","allow_chat","allow_family_context","allow_signs","town"] as const) {
    if (draft[key]===saved[key])continue;
    if(latest[key]!==saved[key]&&latest[key]!==draft[key]) throw Error("Эта настройка изменена на другом устройстве. Проверьте её перед повторным сохранением.");
    Object.assign(update,{[key]:draft[key]});
  }
  if(visibilityOf(draft)!==visibilityOf(saved)) {
    if(visibilityOf(latest)!==visibilityOf(saved)&&visibilityOf(latest)!==visibilityOf(draft)) throw Error("Видимость изменена на другом устройстве. Откройте настройки заново.");
    return withVisibility(update,visibilityOf(draft));
  }
  return withVisibility(update,visibilityOf(latest));
}
