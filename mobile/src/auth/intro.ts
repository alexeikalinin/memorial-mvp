import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import type { MobileApi, User } from "../api/client";
import { introKey } from "../utils/albumGuide";

// Keep a local fallback for older API versions and temporary network failures.
const seen = new Set<string>();

export async function seenOnDevice(api: MobileApi, user: User) {
  const key = introKey(api.getBaseUrl(), user.id);
  if (seen.has(key)) return true;
  try {
    const saved = Platform.OS === "web" ? localStorage.getItem(key) : await SecureStore.getItemAsync(key);
    return saved === "1";
  } catch {
    return false;
  }
}

export function finishIntro(api: MobileApi, user: User) {
  if (user.intro_seen) return;
  const key = introKey(api.getBaseUrl(), user.id);
  seen.add(key);
  void api.markIntroSeen().catch(() => { /* Retry on the next sign-in. */ });
  if (Platform.OS === "web") {
    try { localStorage.setItem(key, "1"); } catch { /* Optional storage. */ }
  } else {
    void SecureStore.setItemAsync(key, "1").catch(() => {});
  }
}
