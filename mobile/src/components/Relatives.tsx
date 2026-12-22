import React, { useCallback, useState } from "react";
import { ActivityIndicator, AppState, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useFocusEffect } from "expo-router";
import type { Memorial, MobileApi, RelativeProfile, Relationship } from "../api/client";
import { colors, styles as s } from "../theme";
import { groupRelatives } from "../utils/relatives";
import { PrivateImage } from "./MediaPlayers";
import { Button, Empty, ErrorText, message } from "./UI";

type Person = ReturnType<typeof groupRelatives>[number]["people"][number];

function Portrait({ api, person }: { api: MobileApi; person: Person }) {
  const [failed, setFailed] = useState(false);
  const fallback = <View style={styles.photo}><Text style={styles.initials}>{person.initials}</Text></View>;
  return person.photo && !failed ? (
    <PrivateImage
      accessible={false}
      source={api.relativePortraitSource(person.id, person.automaticPhoto)}
      onError={() => setFailed(true)}
      style={[styles.photo, person.deceased && styles.remembrance]}
      fallback={fallback}
    />
  ) : fallback;
}

export function Relatives({ api, person, onOpen, onBranch, onRetry }: {
  api: MobileApi;
  person: Pick<Memorial, "id" | "name">;
  onBranch: (id: number, name: string) => void;
  onOpen: (id: number) => void;
  onRetry: () => void;
}) {
  const [links, setLinks] = useState<Relationship[] | null>(null);
  const [profiles, setProfiles] = useState<RelativeProfile[]>([]);
  const [error, setError] = useState("");
  const [webError, setWebError] = useState("");
  const id = person.id;
  useFocusEffect(useCallback(() => {
    let generation = 0;
    async function refresh() {
      const current = ++generation;
      setLinks(null);
      setProfiles([]);
      setError("");
      try {
        const data = await api.getRelationships(id);
        if (generation !== current) return;
        setLinks(data);
        if (!data.length) return;
        // An older server may provide only names. Keep the list usable in that case.
        const tree = await api.getRelativeProfiles(id).catch(() => null);
        if (generation === current && tree?.nodes) setProfiles(tree.nodes);
      } catch (reason) {
        if (generation === current) setError(message(reason));
      }
    }
    void refresh();
    const sub = AppState.addEventListener("change", state => {
      if (state === "active") void refresh();
    });
    return () => { generation++; sub.remove(); };
  }, [api, id]));

  return (
    <>
      <Text style={s.h2}>{person.name}</Text>
      {!!error && <>
        <ErrorText error={error} />
        <Button label="Повторить загрузку" onPress={onRetry} />
      </>}
      {!error && !links && <ActivityIndicator accessibilityLabel="Загрузка родных" color={colors.primary} />}
      {links?.length === 0 && <Empty title="Здесь пока нет родных" body="После добавления связи на сайте здесь появится карточка человека." />}
      {groupRelatives(links ?? [], profiles).map(group => (
        <View key={group.title} style={styles.section}>
          <Text accessibilityRole="header" style={styles.heading}>{group.title}</Text>
          {group.people.map(relative => (
            <View key={relative.key} style={{ gap: 4 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={[relative.fullName, relative.label, relative.years].filter(Boolean).join(", ")}
              accessibilityHint="Открыть страницу человека"
              onPress={() => onOpen(relative.id)}
              style={({ pressed }) => [s.row, s.card, styles.row, pressed && styles.pressed]}
            >
              <Portrait api={api} person={relative} />
              <View style={s.grow}>
                <Text style={styles.name}>{relative.fullName}</Text>
                <View style={styles.relationship}>
                  {relative.heart && (
                    <View style={styles.heart}>
                      <MaterialCommunityIcons accessible={false} name={relative.heart} size={15}
                        color={relative.heart === "heart" ? "#F0BC72" : "#E4B7A3"} />
                    </View>
                  )}
                  <Text style={styles.detail}>{[relative.label, relative.years].filter(Boolean).join(" · ")}</Text>
                </View>
              </View>
              <Text style={styles.arrow}>›</Text>
            </Pressable>
            {relative.hasMore && (
              <Button secondary label={`Родные · ${relative.fullName}`}
                onPress={() => onBranch(relative.id, relative.fullName)} />
            )}
            </View>
          ))}
        </View>
      ))}
      <Button secondary label="Открыть семейное дерево на сайте" onPress={() => {
        setWebError("");
        void Linking.openURL(api.websiteUrl(`/memorials/${id}?tab=family`))
          .catch(() => setWebError("Не удалось открыть сайт. Повторите попытку."));
      }} />
      <ErrorText error={webError} />
      <Text style={s.small}>Полная схема и редактирование доступны на сайте. Может потребоваться вход. Родство не даёт доступа к закрытым материалам.</Text>
    </>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  heading: { fontSize: 18, fontWeight: "600", color: colors.text },
  row: { padding: 14, gap: 12, minHeight: 80 },
  pressed: { backgroundColor: colors.warm },
  photo: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.warm, alignItems: "center", justifyContent: "center" },
  initials: { fontSize: 17, color: colors.primary, fontWeight: "600" },
  name: { flexShrink: 1, fontSize: 18, lineHeight: 25, fontWeight: "600", color: colors.text },
  heart: { width: 21, height: 21, borderRadius: 11, backgroundColor: "#342B20",
    borderColor: "#CFAB70", borderWidth: 1, alignItems: "center", justifyContent: "center" },
  remembrance: { opacity: 0.78 },
  relationship: { flexDirection: "row", alignItems: "center", gap: 5 },
  detail: { flexShrink: 1, fontSize: 15, lineHeight: 22, color: colors.muted },
  arrow: { fontSize: 26, color: colors.primary },
});
