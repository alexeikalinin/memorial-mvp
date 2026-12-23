import React, { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, StyleSheet, View } from "react-native";

// Coordinates are relative to the square artwork, not the caption or screen.
const lights: Record<string, [number, number][]> = {
  autumn: [[51.5, 70.7]], cornflowers: [[82.3, 81.6]], dawn: [[81, 61]],
  eternal: [[49.4, 76.6]], garden: [[39, 83], [52, 79], [66, 83]],
  heritage: [[19.4, 51]], lavender: [[76.8, 63]], light: [[74.2, 69]],
  porcelain: [[74, 78.5], [84, 81]], sun: [[75.5, 64]], velvet: [[79, 79]],
  winter: [[73.7, 62]],
};

function Flame({ x, y, halo, index }: { x: number; y: number; halo: boolean; index: number }) {
  const [pulse] = useState(() => new Animated.Value(0.5));
  useEffect(() => {
    const cycle = Animated.loop(Animated.sequence(
      [0.85, 0.21, 0.62, 0.45, 1, 0.33, 0.67, 0.5].map((toValue, i) =>
        Animated.timing(pulse, {
          toValue, duration: (halo ? 420 : 105) + [32, 90, 12, 57][i % 4] + index * 37,
          useNativeDriver: true, isInteraction: false,
        })),
    ));
    cycle.start();
    return () => cycle.stop();
  }, [pulse, halo, index]);
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.78, 1.17] });
  return (
    <View pointerEvents="none" style={[styles.light, { left: `${x - 6}%`, top: `${y - 6}%` }]}>
      <Animated.View style={[styles.glow, {
        opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.08, 0.27] }),
        transform: [{ scale }],
      }]} />
      {!halo && <Animated.View style={[styles.wick, {
        opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.46, 0.97] }),
        transform: [{ scaleY: scale }, { rotate: pulse.interpolate({ inputRange: [0, 1], outputRange: ["-9deg", "8deg"] }) }],
      }]} />}
    </View>
  );
}

export function SceneFlames({ scene }: { scene: string }) {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (active) setReduced(value);
    }).catch(() => {});
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => { active = false; subscription.remove(); };
  }, []);
  return reduced ? null : lights[scene]?.map(([x, y], i) => (
    <Flame key={x} x={x} y={y} halo={scene === "garden"} index={i} />
  ));
}

const styles = StyleSheet.create({
  light: { width: "12%", aspectRatio: 1, position: "absolute", justifyContent: "center", alignItems: "center" },
  glow: {
    ...StyleSheet.absoluteFill,
    backgroundImage: "radial-gradient(circle closest-side, #FFD88D 0%, #FFC05A80 42%, #FFC05A00 100%)",
  },
  wick: { width: "10%", height: "25%", backgroundColor: "#FFF9D1", borderRadius: 100 },
});
