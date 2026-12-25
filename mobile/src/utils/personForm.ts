import type { Memorial } from "../api/client";
import { personDates } from "./personDates";

export type Precision = "date" | "year" | "unknown";
function dateDraft(value?: string|null, year?: number|null, creating=false) {
  const mode: Precision = value || creating ? "date" : year ? "year" : "unknown";
  return {mode, date:value?.slice(0,10) || "", year:year?.toString() || ""};
}
export function personDraft(p?: Memorial) {
  return {
    legacy: p && !p.given_name && !p.surname ? p.name : "",
    surname:p?.surname || "", given:p?.given_name || "", patronymic:p?.patronymic || "",
    none:!!p?.no_patronymic, city:p?.birth_city || "", unknown:!!p && !p.birth_city,
    birth:dateDraft(p?.birth_date,p?.birth_year_only,!p),
    death:dateDraft(p?.death_date,p?.death_year_only,!p),
    gender:p?.gender ?? null, maiden:p?.maiden_name || "", description:p?.description || "",
  };
}
export type PersonDraft = ReturnType<typeof personDraft>;
export function personPayload(p:PersonDraft) {
  const structured = !p.legacy;
  const given_name=p.given.trim(), surname=p.surname.trim(), patronymic=p.none?null:p.patronymic.trim();
  if(structured && (!surname || !given_name || (!p.none && !patronymic)))
    throw Error("Заполните фамилию, имя и отчество или отметьте «Без отчества».");
  const name=structured ? [surname,given_name,patronymic].filter(Boolean).join(" ") : p.legacy.trim();
  if(!name || name.length>255) throw Error("Укажите имя длиной до 255 символов.");
  if(!p.city.trim() && !p.unknown) throw Error("Укажите место рождения или отметьте «Не знаю».");
  const exact = [p.birth,p.death].map(d=>{
    if(d.mode==="date"&&!d.date) throw Error("Укажите дату, только год или выберите «Не знаю».");
    if(d.mode==="year"&&!/^[1-9]\d{3}$/.test(d.year))throw Error("Укажите год четырьмя цифрами.");
    return d.mode==="date" ? d.date : "";
  });
  const dates=personDates(exact[0],exact[1]);
  const [birth,death]=[p.birth,p.death].map((d,i)=> d.mode==="year"?Number(d.year):Number(exact[i].slice(0,4)));
  if(birth && death && death<birth)throw Error("Год ухода не может быть раньше года рождения.");
  return { name, ...(structured ? {given_name,surname,patronymic,no_patronymic:p.none}:{}),
    birth_city:p.unknown?"":p.city.trim(), ...dates,
    birth_year_only:p.birth.mode==="year"?birth:null,death_year_only:p.death.mode==="year"?death:null,
    gender:p.gender,maiden_name:p.gender==="female"?p.maiden.trim()||null:null, description:p.description.trim() };
}
