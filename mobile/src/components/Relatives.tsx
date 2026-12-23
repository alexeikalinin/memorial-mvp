import React, { useCallback, useState } from "react";
import { ActivityIndicator, AppState, Image, Linking, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useFocusEffect } from "expo-router";
import type { Memorial, MobileApi, RelativeProfile, Relationship } from "../api/client";
import { colors, styles as s } from "../theme";
import { CardForm, ConvertCard, FamilySearch } from "./FamilyCards";
import { branchLinks, familyGenerations, groupRelatives } from "../utils/relatives";
import { PrivateImage } from "./MediaPlayers";
import { Button, Empty, ErrorText, message } from "./UI";

type Person = ReturnType<typeof groupRelatives>[number]["people"][number];

function Portrait({ api, person }: { api: MobileApi; person: Person }) {
  const [failed, setFailed] = useState(false);
  const fallback = <View style={styles.photo}><Text style={styles.initials}>{person.initials}</Text></View>;
  return <View style={styles.oval}><View style={styles.unscaled}>{person.photo && !failed ? (
    <PrivateImage
      accessible={false}
      source={api.relativePortraitSource(person.id, person.automaticPhoto)}
      onError={() => setFailed(true)}
      style={[styles.photo, person.deceased && styles.remembrance]}
      fallback={fallback}
    />
  ) : fallback}</View></View>;
}

export function Relatives({ api, rootId, person, onOpen, onBranch, onRetry, onConverted, listing, onChangeView }: {
  listing: boolean;
  onChangeView: (list: boolean) => void;
  api: MobileApi;
  rootId: number;
  onConverted: (id: number) => void;
  person: Pick<Memorial, "id" | "name">;
  onBranch: (id: number, name: string) => void;
  onOpen: (id: number) => void;
  onRetry: () => void;
}) {
  const [links, setLinks] = useState<Relationship[] | null>(null);
  const [profiles, setProfiles] = useState<RelativeProfile[]>([]);
  const [error, setError] = useState("");
  const [webError, setWebError] = useState("");
  const [form, setForm] = useState<"create" | "edit" | null>(null);
  const [legend, setLegend] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const narrow = width < 330 || fontScale > 1.25;
  const id = person.id;
  const node = profiles.find(profile => profile.memorial_id === id);
  useFocusEffect(useCallback(() => {
    if (form) return;
    let generation = 0;
    async function refresh() {
      const current = ++generation;
      setLinks(null);
      setProfiles([]);
      setError("");
      try {
        // Cards have no memorial route. Fetch the visible one-hop graph, even on an empty page.
        const tree = await api.getRelativeProfiles(id).catch(reason => {
          if (id < 0 || reason?.status !== 404) throw reason;
          return null;
        });
        if (generation !== current) return;
        const data = tree?.edges ? branchLinks(id, tree.nodes, tree.edges)
          : id > 0 ? await api.getRelationships(id) : [];
        if (generation !== current) return;
        setProfiles(tree?.nodes ?? []);
        setLinks(data);
      } catch (reason) {
        if (generation === current) setError(message(reason));
      }
    }
    void refresh();
    const sub = AppState.addEventListener("change", state => {
      if (state === "active") void refresh();
    });
    return () => { generation++; sub.remove(); };
  }, [api, id, form]));

  if (form && node?.can_add_card) {
    return <CardForm api={api} node={node} editing={form === "edit"} onCancel={() => setForm(null)}
      onSaved={() => setForm(null)} />;
  }

  return (
    <>
      <Text style={s.h2}>{node?.name || person.name}</Text>
      {node?.is_card && <>
        <Text style={s.text}>{node.is_living ? "Личная карточка живого родственника" : "Личная карточка"}
          {[node.birth_year, node.death_year].filter(Boolean).length
            ? " · " + [node.birth_year, node.death_year].filter(Boolean).join(" – ") : ""}
        </Text>
        {node.can_add_card && <Button secondary label="Изменить карточку" onPress={() => setForm("edit")} />}
        <ConvertCard api={api} node={node} onOpen={onConverted} />
      </>}
      {node && id > 0 && id !== rootId &&
        <Button secondary label="Открыть страницу" onPress={() => onOpen(id)} />}
      {node?.can_add_card !== undefined && <FamilySearch api={api} root={rootId} onSelect={onBranch} />}
      {!!error && <>
        <ErrorText error={error} />
        <Button label="Повторить загрузку" onPress={onRetry} />
      </>}
      {!error && !links && <ActivityIndicator accessibilityLabel="Загрузка родных" color={colors.primary} />}
      {links?.length === 0 && <Empty title="Здесь пока нет родных" body={node?.can_add_card ? "Начните с одного человека. Достаточно указать родство и имя." : "Здесь появятся доступные вам родственники."} />}
      {!!links?.length && <>
        <View style={styles.toolbar}>
          {[false, true].map(list => (
            <Pressable key={String(list)} accessibilityRole="button"
              accessibilityState={{ selected: listing === list }}
              onPress={() => onChangeView(list)}
              style={[styles.mode, listing === list && styles.active]}>
              <Text style={[s.text, listing === list && styles.activeText]}>{list ? "Список" : "Дуб"}</Text>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" accessibilityLabel="Обозначения"
            accessibilityState={{ expanded: legend }} style={styles.help} onPress={() => setLegend(value => !value)}>
            <MaterialCommunityIcons name="information-outline" color={colors.primary} size={24} />
          </Pressable>
        </View>
        {legend && <View style={[s.card, { gap: 5 }]}>
          <Text style={s.text}>Старшие поколения выше, младшие ниже. Золотая рамка отмечает выбранного человека.</Text>
          <Text style={s.text}>♥ Супруги и партнёры. Разбитое сердце — бывшие супруги.</Text>
          <Text style={s.text}>Приглушённый портрет означает, что известен год ухода. «Ветвь» показывает родных этого человека.</Text>
        </View>}
        <View style={listing ? styles.directory : styles.board}>
          {!listing && <Image accessible={false} source={require("../../assets/oak.webp")}
            resizeMode="cover" style={styles.oak} />}
          {familyGenerations(links, profiles, { id, name: node?.name || person.name }).map((group, index) => (
            <View key={group.title} style={styles.section}>
              {!listing && index > 0 && group.title !== "Другие близкие" && <View style={styles.trunk} />}
              <Text accessibilityRole="header" style={[styles.heading, !listing && styles.tag]}>{group.title}</Text>
              <View style={listing ? styles.directory : styles.level}>
                {group.people.map(relative => {
                  const current = relative.id === id;
                  const card = relative.isCard;
                  return (
                    <View key={relative.id} style={[styles.tile, !listing && !narrow && styles.half, current && styles.focus]}>
                      <Pressable
                        accessibilityRole={current ? "text" : "button"}
                        accessibilityLabel={[relative.fullName, relative.label, relative.years, card && "Карточка"].filter(Boolean).join(", ")}
                        accessibilityHint={current ? undefined : card ? "Открыть личную карточку" : "Открыть страницу человека"}
                        disabled={current}
                        onPress={() => card ? onBranch(relative.id, relative.fullName) : onOpen(relative.id)}
                        style={({ pressed }) => [listing ? styles.row : styles.treePerson, pressed && styles.pressed]}>
                        <Portrait api={api} person={relative} />
                        <View style={listing ? s.grow : styles.caption}>
                          <Text style={[styles.name, !listing && styles.center]}>{relative.fullName}</Text>
                          <View style={[styles.relationship, !listing && styles.centered]}>
                            {relative.heart && <MaterialCommunityIcons accessible={false} name={relative.heart} size={16}
                              color={relative.heart === "heart" ? colors.primary : "#E4B7A3"} />}
                            <Text style={[styles.detail, !listing && styles.center]}>{relative.label}</Text>
                          </View>
                          {!!relative.years && <Text style={[styles.detail, !listing && styles.center]}>{relative.years}</Text>}
                          {card && <Text style={[styles.detail, !listing && styles.center]}>Карточка</Text>}
                        </View>
                        {listing && !current && <Text style={styles.arrow}>›</Text>}
                      </Pressable>
                      {!current && relative.hasMore && !card && (
                        <Pressable accessibilityRole="button" accessibilityLabel={`Родные · ${relative.fullName}`}
                          onPress={() => onBranch(relative.id, relative.fullName)} style={styles.branch}>
                          <MaterialCommunityIcons name="family-tree" color={colors.primary} size={18} />
                          <Text style={styles.branchTitle}>Ветвь</Text>
                        </Pressable>
                      )}
                    </View>
                  );
                })}
              </View>
            </View>
          ))}
        </View>
      </>}
      {node?.can_add_card && <>
        <Text style={s.text}>Карточку видите только вы. Она бесплатна и не занимает место для мемориала.</Text>
        <Button label="Добавить родственника" onPress={() => setForm("create")} />
      </>}
      <Button secondary label="Открыть семейное дерево на сайте" onPress={() => {
        setWebError("");
        void Linking.openURL(api.websiteUrl(`/memorials/${rootId}?tab=family`))
          .catch(() => setWebError("Не удалось открыть сайт. Повторите попытку."));
      }} />
      <ErrorText error={webError} />
      <Text style={s.small}>На сайте может потребоваться вход. Родство не даёт доступа к закрытым материалам.</Text>
    </>
  );
}

const styles = StyleSheet.create({
  toolbar: { ...s.row, gap: 6 },
  mode: { flex: 1, alignItems: "center", justifyContent: "center", minHeight: 46, borderRadius: 13, backgroundColor: colors.surface },
  active: { backgroundColor: colors.primary },
  activeText: { color: colors.bg, fontWeight: "600" },
  help: { minWidth: 46, minHeight: 46, alignItems: "center", justifyContent: "center" },
  directory: { gap: 12 },
  board: { marginHorizontal: -14, overflow: "hidden", borderRadius: 20, padding: 8, backgroundColor: colors.bg },
  oak: { ...StyleSheet.absoluteFill, width: "100%", height: "100%", opacity: 0.75 },
  trunk: { width: 2, height: 18, backgroundColor: colors.accent, alignSelf: "center" },
  section: { gap: 7, paddingVertical: 5 },
  heading: { fontSize: 17, fontWeight: "600", color: colors.text },
  tag: { alignSelf: "center", backgroundColor: "#181715E8", borderRadius: 12, overflow: "hidden", paddingHorizontal: 10, paddingVertical: 4, textAlign: "center" },
  level: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 },
  tile: { width: "100%", borderRadius: 15, backgroundColor: "#24211EEE", overflow: "hidden", borderColor: colors.border, borderWidth: 1 },
  half: { width: "48%" },
  focus: { borderColor: colors.primary, backgroundColor: "#382D20F5" },
  row: { ...s.row, padding: 12, gap: 10, minHeight: 80 },
  treePerson: { alignItems: "center", paddingVertical: 10, paddingHorizontal: 5, gap: 6, flexGrow: 1 },
  caption: { alignSelf: "stretch" },
  center: { textAlign: "center" },
  centered: { justifyContent: "center" },
  branch: { ...s.row, justifyContent: "center", minHeight: 44, gap: 6, borderTopWidth: 1, borderTopColor: colors.border },
  branchTitle: { fontSize: 16, color: colors.primary },
  pressed: { backgroundColor: colors.warm },
  oval: { width: 60, height: 60, borderRadius: 30, overflow: "hidden", borderWidth: 1, borderColor: colors.accent, transform: [{scaleX: 0.82}] },
  unscaled: { flex: 1, transform: [{scaleX: 1 / 0.82}] },
  photo: { width: "100%", height: "100%", backgroundColor: colors.warm, alignItems: "center", justifyContent: "center" },
  initials: { fontSize: 17, color: colors.primary, fontWeight: "600" },
  name: { ...s.h2, fontSize: 17, lineHeight: 22 },
  remembrance: { opacity: 0.78 },
  relationship: { flexDirection: "row", alignItems: "center", gap: 4 },
  detail: { flexShrink: 1, fontSize: 15, lineHeight: 21, color: colors.muted },
  arrow: { fontSize: 26, color: colors.primary },
});
