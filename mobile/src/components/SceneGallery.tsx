import React, { useState } from "react";
import { Image, Pressable, ScrollView, Text } from "react-native";
import { ApiError, type Memorial, type MobileApi } from "../api/client";
import scenes from "../scenes.json";
import { colors, styles as s } from "../theme";
import { MemorialCover } from "./MemorialCover";
import { sceneImages } from "./sceneImages";
import { Button, ErrorText, message } from "./UI";

export function SceneGallery({ person, api, onSaved }: {
  person: Memorial;
  api: MobileApi;
  onSaved: (appearance: Memorial["appearance_settings"]) => void;
}) {
  const saved = person.appearance_settings?.scene ?? null;
  // Undefined closes the picker. Null actively previews the original cover.
  const [choice, setChoice] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (choice === undefined) return (
    <>
      <MemorialCover person={person} api={api} />
      <Button secondary label="Выбрать фон страницы" onPress={() => setChoice(saved)} />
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
      <Text style={s.h2}>Фон страницы</Text>
      <Text style={s.text}>Листайте фоны влево. Все 12 вариантов доступны без оплаты.</Text>
      <ScrollView horizontal contentContainerStyle={{ gap: 12, paddingBottom: 8 }}>
        {scenes.map(scene => {
          const selected = choice === scene.id;
          return (
            <Pressable key={scene.id} accessibilityRole="button"
              accessibilityState={{ selected, disabled: busy }} disabled={busy}
              onPress={() => select(scene.id)}
              style={{ width: 150, padding: 6, gap: 6, borderRadius: 14, borderWidth: 2,
                backgroundColor: selected ? colors.warm : colors.surface,
                borderColor: selected ? colors.primary : colors.border }}>
              <Image accessible={false} source={sceneImages[scene.id]}
                style={{ width: "100%", aspectRatio: 1, borderRadius: 9 }} />
              <Text style={s.text}>{selected ? "✓ " : ""}{scene.title}</Text>
              <Text style={s.small}>{scene.premium ? "Премиум" : "Базовый"}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <Button secondary disabled={busy || choice === null} label="Без фона" onPress={() => select(null)} />
      <MemorialCover person={preview} api={api} />
      <ErrorText error={error} />
      <Button label="Сохранить фон" busy={busy} disabled={choice === saved} onPress={() => void save()} />
      <Button secondary label="Отмена" disabled={busy} onPress={() => select(undefined)} />
    </>
  );
}
