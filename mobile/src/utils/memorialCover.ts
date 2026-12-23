import scenes from "../scenes.json";
import type { Memorial } from "../api/client";

// The bundled sprite sheets use the same cell order as the web editor.
export const species = ["carnations", "roses", "chrysanthemums", "lilies", "asters", "gerberas"];
export const shades = ["red", "white", "yellow", "pink", "purple", "blue"];
export const candles = ["classic", "taper", "votive", "lantern", "lampada", "pillar", "beeswax", "tea_light", "memorial_glass", "oil_lamp"];

export function memorialCover(person: Memorial) {
  const look = person.appearance_settings;
  const scene = scenes.find(item => item.id === look?.scene);
  const theme = look?.theme === "family" || look?.theme === "portrait" ? look.theme : "album";
  const familyId = look?.family_photo_id;
  const photo = theme === "family" && familyId
    ? person.media?.find(item => item.id === familyId && item.memorial_id === person.id && item.media_type === "photo")
    : null;
  const row = species.indexOf(look?.flower_type ?? (look ? "carnations" : "lilies"));
  const col = shades.indexOf(look?.flower_color ?? (!look || look.flowers === "white_carnations" ? "white" : "red"));
  return {
    theme,
    scene,
    familyPhoto: photo?.id,
    quote: look?.quote ?? "Тепло, которое\nостаётся с нами",
    flowers: scene || look?.flowers === "none" ? null : Math.max(0, row) * 6 + Math.max(0, col),
    candle: scene || look?.candle === "none" ? null : Math.max(0, candles.indexOf(look?.candle ?? "classic")),
  } as const;
}
