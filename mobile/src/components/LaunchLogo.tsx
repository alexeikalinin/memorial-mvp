import React, { useCallback, useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Platform, StyleSheet, View } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";

// Rendered from the “1 + 3” tab in previews/launch-dec24/together.html.
// Keep the splash independent of the network and of session hydration.
const launchClip = require("../../assets/launch-together.mp4");

export function LaunchLogo() {
  const [phase, setPhase] = useState<"checking" | "playing" | "done">("checking");
  const finish = useCallback(() => setPhase("done"), []);

  useEffect(() => {
    if (phase === "done") return;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", reduced => {
      if (reduced) finish();
    });
    let active = true;
    if (phase === "checking") {
      void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
        if (active) setPhase(reduced ? "done" : "playing");
      }).catch(finish);
    }
    // A missing accessibility response or stalled decoder must never block the app.
    // On Android the native view can mount much later than the JS component.
    // Its playback timeout starts at layout. This is only a final safety net.
    const limit = setTimeout(finish, phase === "checking" ? 600 : Platform.OS === "android" ? 8500 : 3500);
    return () => {
      active = false;
      clearTimeout(limit);
      subscription.remove();
    };
  }, [phase, finish]);

  if (phase === "done") return null;
  if (phase === "checking") return <View style={styles.backdrop} />;
  return <OpeningFilm onFinish={finish} />;
}

// Unmount the player when the logo fades so the recorder can own the audio session.
function OpeningFilm({ onFinish }: { onFinish: () => void }) {
  const [opacity] = useState(() => new Animated.Value(1));
  const [attached, setAttached] = useState(Platform.OS !== "android");
  const player = useVideoPlayer(launchClip, instance => {
    instance.muted = true;
    instance.audioMixingMode = "mixWithOthers";
    instance.timeUpdateEventInterval = 0.05;
  });

  useEffect(() => {
    if (!attached) return;
    const timeout = Platform.OS === "android" ? setTimeout(onFinish, 4000) : undefined;
    let fading = false;
    const fade = Animated.timing(opacity, {
      toValue: 0, duration: 260, useNativeDriver: Platform.OS !== "web",
    });
    const time = player.addListener("timeUpdate", ({ currentTime }) => {
      if (currentTime < 2.7 || fading) return;
      fading = true;
      fade.start(({ finished }) => { if (finished) onFinish(); });
    });
    const end = player.addListener("playToEnd", onFinish);
    const status = player.addListener("statusChange", event => {
      if (event.status === "error") onFinish();
    });
    if (player.status === "error") onFinish();
    else player.play();
    return () => {
      clearTimeout(timeout);
      status.remove();
      time.remove();
      end.remove();
      fade.stop();
    };
  }, [attached, onFinish, opacity, player]);

  return (
    <Animated.View style={[styles.backdrop, { opacity }]} accessibilityViewIsModal
      accessible accessibilityLabel="Вспоминай" testID="launch-together">
      <VideoView style={styles.film} player={player} nativeControls={false}
        onLayout={Platform.OS === "android" ? () => setAttached(true) : undefined}
        pointerEvents="none" contentFit="contain" surfaceType="textureView"
        allowsVideoFrameAnalysis={false} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "#151412" },
  film: { width: "100%", height: "100%" },
});
