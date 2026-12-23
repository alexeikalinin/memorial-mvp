import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { ApiError, type Memorial, type MobileApi } from "../api/client";
import scenes from "../scenes.json";
import { colors, styles as s } from "../theme";
import { MemorialCover } from "./MemorialCover";
import { sceneImages } from "./sceneImages";
import { Button, ErrorText, message } from "./UI";

const thumbWidth = 154;
const gap = 10;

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
  const swipe = useMemo(() => PanResponder.create({
    // Let the page own taps, vertical drags and ambiguous diagonals.
    onMoveShouldSetPanResponder: (_, { dx, dy, numberActiveTouches }) =>
      !busy && numberActiveTouches === 1 && Math.abs(dx) >= 12 && Math.abs(dx) > Math.abs(dy) * 1.5,
    onPanResponderRelease: (_, { dx, dy }) => {
      if (Math.abs(dx) >= 36 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1);
    },
  }), [busy, move]);

  if (choice === undefined) return (
    <>
      <MemorialCover person={person} api={api} />
      {children}
      <Button secondary label="Выбрать оформление" onPress={() => setChoice(saved)} />
    </>
  );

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

  const preview = choice === null && !saved ? person : {
    ...person, appearance_settings: { ...person.appearance_settings, scene: choice },
  };
  return (
    <>
      <Text style={s.h2}>Оформление страницы</Text>
      <Text style={s.text}>Листайте обложку влево или вправо. До сохранения изменения видны только вам.</Text>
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
      <View style={s.row}>
        <Pressable accessibilityRole="button" accessibilityLabel="Предыдущее оформление"
          disabled={busy} onPress={() => move(-1)} style={styles.arrow}>
          <MaterialCommunityIcons accessible={false} name="chevron-left" size={28} color={colors.primary} />
        </Pressable>
        <Text accessibilityLiveRegion="polite" style={[s.text, s.grow, styles.title]}>
          {index < 0 ? "Без фона" : scenes[index].title}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Следующее оформление"
          disabled={busy} onPress={() => move(1)} style={styles.arrow}>
          <MaterialCommunityIcons accessible={false} name="chevron-right" size={28} color={colors.primary} />
        </Pressable>
      </View>
      <View {...swipe.panHandlers}>
        <MemorialCover person={preview} api={api} />
      </View>
      <Button secondary disabled={busy || choice === null} label="Без фона" onPress={() => select(null)} />
      <ErrorText error={error} />
      <Button label="Сохранить фон" busy={busy} disabled={choice === saved} onPress={() => void save()} />
      <Button secondary label="Отмена" disabled={busy} onPress={() => select(undefined)} />
    </>
  );
}

const styles = StyleSheet.create({
  arrow: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.warm,
    alignItems: "center", justifyContent: "center" },
  title: { textAlign: "center", fontWeight: "600" },
});
