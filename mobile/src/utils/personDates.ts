// Preserve the canonical YYYY-MM-DD order even for a partially filled draft.
// An empty draft has no separators and clears a previously saved date.
export function dateParts(value: string): [string, string, string] {
  const [year = "", month = "", day = ""] = value.split("-");
  return [day, month, year];
}

export function changeDatePart(value: string, part: number, raw: string) {
  const parts = dateParts(value);
  const input = raw.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
  const local = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(input);
  if (iso) return { value: input, advance: false };
  if (local) return { value: [local[3],local[2].padStart(2,"0"),local[1].padStart(2,"0")].join("-"), advance: false };
  if (/^\d{8}$/.test(input)) {
    return { value: [input.slice(4),input.slice(2,4),input.slice(0,2)].join("-"), advance: false };
  }
  const length = part === 2 ? 4 : 2;
  if (!/^\d*$/.test(input) || input.length > length) return { value, advance:false };
  parts[part] = input;
  return {
    value: parts.some(Boolean) ? [...parts].reverse().join("-") : "",
    advance: part < 2 && input.length === length,
  };
}

export function personDates(birth: string, death: string) {
  for (const [value, label] of [[birth, "Дата рождения"], [death, "Дата ухода"]]) {
    if (!value) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error(label + " введена не полностью. Укажите день, месяц и год или очистите дату.");
    if (value.startsWith("0000") || Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== value) {
      throw Error(label + " указана неверно. Проверьте день, месяц и год.");
    }
  }
  if (birth && death && birth > death) throw Error("Дата ухода не может быть раньше даты рождения.");
  return {birth_date:birth ? `${birth}T00:00:00` : null, death_date:death ? `${death}T00:00:00` : null};
}

export function fullLifeDates(person: {birth_date?: string | null; death_date?: string | null; birth_year_only?:number|null; death_year_only?:number|null}) {
 return [person.birth_date||person.birth_year_only?.toString(),person.death_date||person.death_year_only?.toString()].filter(Boolean).map(value=>{const match=value!.match(/^(\d{4})-(\d{2})-(\d{2})/);return match?`${match[3]}.${match[2]}.${match[1]}`:value}).join(" — ");
}
