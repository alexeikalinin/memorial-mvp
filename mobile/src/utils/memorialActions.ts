import type { Memorial } from "../api/client";

export function memorialActions(person: Pick<Memorial, "is_public" | "allow_memories" | "current_user_role"> | null) {
  const role = person?.current_user_role;
  const publicLink = person?.is_public === true;
  const invite = role === "owner";
  const edit = invite || role === "editor";
  return {
    publicLink,
    invite,
    edit,
    share: publicLink || invite,
    memories: !!role || publicLink,
    addMemory: edit || (publicLink && person?.allow_memories !== false),
  };
}
