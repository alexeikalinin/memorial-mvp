import type { User } from "../api/client";

// The server checks actual ownership separately from the page role.
export function chatAccess(user: User | null, ownerId?: number) {
  const owner = !!user && (user.id === ownerId || !!user.is_admin || !!user.is_service_owner);
  const demo = !!(user?.is_demo || user?.is_admin || user?.is_service_owner);
  const plan = user?.subscription_plan || "free";
  return {
    owner,
    family: owner && (demo || ["plus", "pro"].includes(plan)),
    audio: owner && (demo || ["plus", "pro", "lifetime", "lifetime_pro"].includes(plan)),
  };
}
