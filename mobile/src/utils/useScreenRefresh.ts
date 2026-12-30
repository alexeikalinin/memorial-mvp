import { useCallback } from "react";
import { AppState, Platform } from "react-native";
import { useFocusEffect } from "expo-router";

/** Only refresh the foreground route. Do not poll inactive native screens or hidden browser tabs. */
export function useScreenRefresh(refresh: (silent: boolean) => void, cancel?: () => void, interval = 30000) {
  useFocusEffect(useCallback(() => {
    const web = Platform.OS === "web" && typeof document !== "undefined";
    let last = 0;
    const run = (silent: boolean) => {
      if (web ? document.hidden : AppState.currentState === "background") return;
      if (Date.now() - last < 500) return;
      last = Date.now();
      refresh(silent);
    };
    const resume = () => run(true);
    run(false);
    const sub = AppState.addEventListener("change", state => { if (state === "active") resume(); });
    if (web) {
      document.addEventListener("visibilitychange", resume);
      window.addEventListener("focus", resume);
    }
    const timer = setInterval(resume, interval);
    return () => {
      clearInterval(timer);
      sub.remove();
      if (web) {
        document.removeEventListener("visibilitychange", resume);
        window.removeEventListener("focus", resume);
      }
      cancel?.();
    };
  }, [refresh, cancel, interval]));
}
