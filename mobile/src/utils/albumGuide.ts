import chapters from "../cinema.json";
import type { User } from "../api/client";

// Only an ordinary home visit can start the film. Never cover a link, invite or search.
export function canStartIntro(
  user: Pick<User, "intro_seen" | "is_demo" | "is_service_owner" | "is_admin">,
  params: Record<string, unknown>,
) {
  return !user.intro_seen && !user.is_demo && !user.is_service_owner && !user.is_admin &&
    !Object.keys(params).some(key => params[key] != null);
}

export function introKey(base: string, id: number) {
  // SecureStore keys accept only letters, digits, dots, underscores and hyphens.
  return "vspomin.intro." + base.replace(/[^A-Za-z0-9.-]/g, c => "_" + c.charCodeAt(0) + "_") + "." + id;
}

export const lastChapter = chapters.length - 1;
export const durationFor = (index: number) =>
  Math.max(8500, 2400 + chapters[index].slice(1).join(" ").trim().split(/\s+/).length * 390);

// The edges of the film stop navigation. Only a button can open the form.
export function guideGesture(startX: number, width: number, dx: number, dy: number, ms: number) {
  if (Math.abs(dx) > Math.max(38, Math.abs(dy) * 1.3)) return dx < 0 ? 1 : -1;
  if (ms < 310 && Math.hypot(dx, dy) < 14) return startX < width * 0.38 ? -1 : 1;
  return 0;
}
