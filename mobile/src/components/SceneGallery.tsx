import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo, Animated, Image, Modal, Platform, type GestureResponderEvent, useWindowDimensions,
  Pressable, ScrollView, StyleSheet, Text, View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { ApiError, type Memorial, type MobileApi } from "../api/client";
import scenes from "../scenes.json";
import { colors, styles as s } from "../theme";
import { MemorialCover } from "./MemorialCover";
import { sceneImages } from "./sceneImages";
import { Button, ErrorText, message } from "./UI";

const thumbWidth = 154;
const gap = 10;

function SwipeHint() {
  const [offset] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let cancelled = false;
    const slide = (toValue: number, duration: number) => Animated.timing(offset, {
      toValue, duration, useNativeDriver: Platform.OS !== "web",
    });
    const demo = Animated.sequence([
      Animated.delay(450), slide(-11, 330), slide(11, 620), slide(0, 330),
    ]);
    const stop = () => {
      cancelled = true;
      demo.stop();
      offset.setValue(0);
    };
    const changes = AccessibilityInfo.addEventListener("reduceMotionChanged", reduced => {
      if (reduced) stop();
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!cancelled && !reduced) demo.start();
    }).catch(stop);
    return () => { changes.remove(); stop(); };
  }, [offset]);
  return (
    <View style={s.row}>
      <Animated.View style={{ paddingHorizontal: 10, transform: [{ translateX: offset }] }}>
        <MaterialCommunityIcons accessible={false} name="gesture-swipe-horizontal" size={30} color={colors.primary} />
      </Animated.View>
      <Text style={[s.text, s.grow]}>Смахните фон вбок или нажмите на стрелку</Text>
    </View>
  );
}

export function SceneGallery({ person, api, onSaved, children }: {
  children?: React.ReactNode;
  person: Memorial;
  api: MobileApi;
  onSaved: (appearance: Memorial["appearance_settings"]) => void;
}) {
  const saved = person.appearance_settings?.scene ?? null;
  // Undefined closes the picker. Null actively previews the original cover.
  const [choice, setChoice] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const strip = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [previewWidth, setPreviewWidth] = useState(0);
  const [stripWidth, setStripWidth] = useState(0);
  const index = scenes.findIndex(scene => scene.id === choice);
  const centerSelection = useCallback(() => {
    if (!stripWidth || index < 0) return;
    const center = index * (thumbWidth + gap) + thumbWidth / 2;
    const end = scenes.length * (thumbWidth + gap) - gap - stripWidth;
    strip.current?.scrollTo({ x: Math.max(0, Math.min(end, center - stripWidth / 2)), animated: false });
  }, [index, stripWidth]);
  useEffect(centerSelection, [centerSelection]);

  const move = useCallback((step: -1 | 1) => {
    if (busy) return;
    setError("");
    setChoice(current => {
      if (current === undefined) return current;
      const position = scenes.findIndex(scene => scene.id === current);
      const start = position < 0 && step === -1 ? 0 : position;
      return scenes[(start + step + scenes.length) % scenes.length].id;
    });
  }, [busy]);
  // Read the presenting window's insets before entering the native modal.
  const insets = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const available = height - insets.top - insets.bottom;
  const compact = available < 550 || fontScale > 1.4;
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  function resetSwipe() { start.current = null; }
  function beginSwipe({ nativeEvent: e }: GestureResponderEvent) {
    const touch = e.touches[0];
    start.current = !busy && e.touches.length === 1
      ? { x: touch.pageX, y: touch.pageY, id: touch.identifier } : null;
  }
  // Observe raw touches so a parent scroll view taking the responder cannot
  // swallow the release. Commit once, then ignore the rest of this drag.
  function trackSwipe({ nativeEvent: e }: GestureResponderEvent) {
    const origin = start.current;
    const touch = e.touches[0] ?? e.changedTouches[0];
    if (!origin || !touch || e.touches.length > 1 || origin.id !== touch.identifier) return resetSwipe();
    const dx = touch.pageX - origin.x, dy = Math.abs(touch.pageY - origin.y);
    if (dy > 12 && dy >= Math.abs(dx)) return resetSwipe();
    if (Math.abs(dx) >= 32 && Math.abs(dx) > dy * 1.35) {
      resetSwipe();
      move(dx < 0 ? 1 : -1);
    }
  }

  function select(id: string | null | undefined) {
    setChoice(id);
    setError("");
  }

  async function save() {
    if (busy || choice === undefined || choice === saved) return;
    setBusy(true);
    setError("");
    try {
      const updated = await api.setScene(person.id, choice);
      onSaved(updated.appearance_settings);
      select(undefined);
    } catch (e) {
      setError(e instanceof ApiError && [404, 405].includes(e.status)
        ? "Фон не сохранён. Обновите страницу и попробуйте ещё раз." : message(e));
    } finally {
      setBusy(false);
    }
  }

  const preview = choice === undefined || (choice === null && !saved) ? person : {
    ...person, appearance_settings: { ...person.appearance_settings, scene: choice },
  };
  const saveControls = (
    <View style={styles.footer}>
      <ErrorText error={error} />
      <Button label="Сохранить фон" busy={busy} disabled={choice === saved} onPress={() => void save()} />
    </View>
  );
  const cancel = () => { if (!busy) select(undefined); };
  return (
    <>
      <MemorialCover person={person} api={api} />
      {children}
      <Button secondary label="Выбрать оформление" onPress={() => setChoice(saved)} />
      {choice !== undefined && (
        <Modal visible presentationStyle="fullScreen" onRequestClose={cancel}>
          <View style={[s.screen, {
            paddingTop: insets.top, paddingBottom: insets.bottom,
            paddingLeft: insets.left, paddingRight: insets.right,
          }]}>
            <View style={[s.row, styles.header]}>
              <Text style={[s.h2, s.grow, { fontSize: 21 }]}>Оформление</Text>
              <Button secondary label="Отмена" disabled={busy} onPress={cancel} />
            </View>
            <ScrollView directionalLockEnabled style={s.grow} contentContainerStyle={styles.editor}>
              <SwipeHint />
              <View style={{ width: "100%", alignSelf: "center", maxWidth: Math.max(270, available * 0.49) }}
                onLayout={e => setPreviewWidth(e.nativeEvent.layout.width)}>
                <View onTouchStart={beginSwipe} onTouchMove={trackSwipe}
                  onTouchEnd={e => { trackSwipe(e); resetSwipe(); }} onTouchCancel={resetSwipe}
                  style={{ touchAction: "pan-y" }}>
                  <View pointerEvents="none">
                    <MemorialCover person={preview} api={api} />
                  </View>
                </View>
                <View pointerEvents="box-none" style={[styles.arrows, { top: index < 0 ? 44 : Math.max(44, previewWidth * 0.28 - 24) }]}>
                  {([-1, 1] as const).map(step => (
                    <Pressable key={step} accessibilityRole="button"
                      accessibilityLabel={step < 0 ? "Предыдущее оформление" : "Следующее оформление"}
                      accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => move(step)}
                      style={({ pressed }) => [styles.arrow, pressed && styles.pressed]}>
                      <MaterialCommunityIcons accessible={false} name={step < 0 ? "chevron-left" : "chevron-right"}
                        size={36} color={colors.primary} />
                    </Pressable>
                  ))}
                </View>
              </View>
              <Text accessibilityLiveRegion="polite" style={[s.text, styles.title]}>
                {index < 0 ? "Без фона" : `${scenes[index].title} · ${index + 1} из ${scenes.length}`}
              </Text>
              <ScrollView horizontal ref={strip} onLayout={e => setStripWidth(e.nativeEvent.layout.width)}
                onContentSizeChange={centerSelection} style={{ flexGrow: 0, flexShrink: 0 }}
                contentContainerStyle={{ alignItems: "flex-start", gap, paddingBottom: 8 }}>
                {scenes.map(scene => {
                  const selected = choice === scene.id;
                  return (
                    <Pressable key={scene.id} accessibilityRole="button"
                      accessibilityState={{ selected, disabled: busy }} disabled={busy}
                      onPress={() => select(scene.id)}
                      style={{ width: thumbWidth, padding: 6, gap: 6, borderRadius: 14, borderWidth: 2,
                        backgroundColor: selected ? colors.warm : colors.surface,
                        borderColor: selected ? colors.primary : colors.border }}>
                      <Image accessible={false} source={sceneImages[scene.id]}
                        resizeMode="contain" style={{ width: 138, height: 138, borderRadius: 9 }} />
                      <Text style={[s.text, {minHeight: 46, fontSize: 16, lineHeight: 22}]}>{scene.title}</Text>
                      <Text style={s.small}>{selected ? "✓ Выбрано" : "Примерить"}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <Button secondary disabled={busy || choice === null} label="Без фона" onPress={() => select(null)} />
              <Text style={s.subtitle}>До сохранения изменения видны только вам.</Text>
              {compact && saveControls}
            </ScrollView>
            {!compact && saveControls}
          </View>
        </Modal>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderColor: colors.border },
  editor: { padding: 16, gap: 14, width: "100%", maxWidth: 720, alignSelf: "center" },
  footer: { paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderColor: colors.border },
  arrows: { position: "absolute", left: 8, right: 8, flexDirection: "row", justifyContent: "space-between" },
  arrow: { width: 48, height: 48, borderRadius: 24, backgroundColor: "#181715ED",
    borderWidth: 1.5, borderColor: colors.primary, alignItems: "center", justifyContent: "center" },
  pressed: { backgroundColor: colors.warm, transform: [{ scale: 0.94 }] },
  title: { textAlign: "center", fontWeight: "600" },
});
