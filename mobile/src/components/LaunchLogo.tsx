import React, { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet } from "react-native";
import { colors, serif } from "../theme";
import { Logo } from "./UI";

// Keep the router and session hydration running beneath the opening logo.
export function LaunchLogo() {
  const [progress] = useState(() => new Animated.Value(0));
  const [finished, setFinished] = useState(false);
  useEffect(() => {
    let active = true;
    const animation = Animated.timing(progress, {
      toValue: 1, duration: 3000, easing: Easing.linear, useNativeDriver: true,
    });
    function finish() {
      if (!active) return;
      active = false;
      setFinished(true);
      animation.stop();
    }
    const timer = setTimeout(finish, 3500);
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", reduced => {
      if (reduced) finish();
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!active) return;
      if (reduced) finish();
      else animation.start(finish);
    }).catch(finish);
    return () => { active = false; clearTimeout(timer); subscription.remove(); animation.stop(); };
  }, [progress]);
  if (finished) return null;
  const opacity = (start: number, end: number, from = 0, to = 1) =>
    progress.interpolate({ inputRange: [start, end], outputRange: [from, to], extrapolate: "clamp" });
  return (
    <Animated.View pointerEvents="none" style={[styles.backdrop, { opacity: opacity(0.85, 1, 1, 0) }]}>
      <Animated.View style={{ opacity: opacity(0, 0.18) }}><Logo /></Animated.View>
      <Animated.Text textBreakStrategy="balanced" style={[styles.slogan, { opacity: opacity(0.2, 0.44) }]}>
        Родные голоса остаются с нами
      </Animated.Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, justifyContent: "center", alignItems: "center",
    backgroundColor: colors.bg, paddingHorizontal: 20, gap: 22 },
  slogan: { fontFamily: serif, fontSize: 21, lineHeight: 29, color: colors.text,
    textAlign: "center" },
});
