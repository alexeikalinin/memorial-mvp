export function albumCount(n: number, kind: "stories" | "media") {
  const forms = kind === "stories"
    ? ["сохранённая история", "сохранённые истории", "сохранённых историй"]
    : ["материал", "материала", "материалов"];
  const last = n % 10;
  const index = n % 100 >= 11 && n % 100 <= 14 ? 2 : last === 1 ? 0 : last >= 2 && last <= 4 ? 1 : 2;
  return n + " " + forms[index];
}
