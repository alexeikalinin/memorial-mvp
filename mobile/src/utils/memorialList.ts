import type { Memorial } from "../api/client";
import { fullLifeDates } from "./personDates";

export function listName(item: Memorial) {
  const maiden = item.maiden_name?.trim();
  return maiden && item.gender !== "male" ? `${item.name} (${maiden})` : item.name;
}

export function listDates(item: Memorial) {
  const dates = fullLifeDates(item);
  if (!dates || ((item.birth_date||item.birth_year_only) && (item.death_date||item.death_year_only))) return dates;
  return (item.birth_date || item.birth_year_only ? "Род. " : "Ум. ") + dates;
}

const normalize = (text: string) => text.toLowerCase().replaceAll("ё", "е");

export function filterMemorials(items: Memorial[], query: string) {
  const words = normalize(query.trim()).split(/\s+/);
  if (!words[0]) return items;
  return items.filter(item => {
    const text = normalize([item.name, item.maiden_name, fullLifeDates(item)].join(" "));
    return words.every(word => text.includes(word));
  });
}

export function albumYears(item: Memorial) {
  const birth = item.birth_date?.slice(0, 4) || item.birth_year_only;
  const death = item.death_date?.slice(0, 4) || item.death_year_only;
  if (!birth && death) return "Ум. " + death;
  return [birth, death].filter(Boolean).join(" — ");
}

export function albumColumns(width: number, fontScale: number) {
  // Reserve room for the screen padding, gaps and text at the user's chosen size.
  const available = Math.min(width, 760) - 24;
  return Math.max(1, Math.min(3, Math.floor(available / (146 * Math.max(1, fontScale)))));
}
