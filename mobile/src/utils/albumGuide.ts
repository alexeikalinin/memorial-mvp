import chapters from "../cinema.json";

export const lastChapter = chapters.length - 1;
export const durationFor = (index: number) =>
  Math.max(8500, 2400 + chapters[index].slice(1).join(" ").trim().split(/\s+/).length * 390);

// The edges of the film stop navigation. Only a button can open the form.
export function guideGesture(startX: number, width: number, dx: number, dy: number, ms: number) {
  if (Math.abs(dx) > Math.max(38, Math.abs(dy) * 1.3)) return dx < 0 ? 1 : -1;
  if (ms < 310 && Math.hypot(dx, dy) < 14) return startX < width * 0.38 ? -1 : 1;
  return 0;
}
