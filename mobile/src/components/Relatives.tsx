import React, { useCallback, useRef, useState } from "react";
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from "react-native";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { router, useFocusEffect } from "expo-router";
import type { Memorial, MobileApi, RelativeProfile } from "../api/client";
import { colors, styles as s } from "../theme";
import { CardForm, ConvertCard, FamilySearch } from "./FamilyCards";
import { joinOak, layoutOak, type Graph, type Member } from "../utils/FamilyOak";
import { FamilyOak } from "./FamilyOak";
import { Button, Empty, ErrorText, message } from "./UI";

export function Relatives({ api, rootId, person, onOpen, onBranch, onRetry, onConverted, listing, onChangeView, onGesture }: {
  onGesture: (active: boolean) => void;
  listing: boolean;
  onChangeView: (list: boolean) => void;
  api: MobileApi;
  rootId: number;
  onConverted: (id: number) => void;
  person: Pick<Memorial, "id" | "name" | "tree_layout_json">;
  onBranch: (id: number, name: string) => void;
  onOpen: (id: number) => void;
  onRetry: () => void;
}) {
  const id = person.id;
  const [focus, setFocus] = useState(id);
  const [graph, setGraph] = useState<Graph>();
  const [error, setError] = useState("");
  const [form, setForm] = useState<"create" | "edit" | null>(null);
  const [legend, setLegend] = useState(false);
  const [search, setSearch] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const node = graph?.nodes.find(n => n.memorial_id === focus);
  useFocusEffect(useCallback(() => {
    if (form) return;
    async function refresh() {
      const current = ++request.current;
      setGraph(undefined);
      setFocus(id);
      setBusy(false);
      setSearch(false);
      setError("");
      try {
        const tree = await api.getRelativeProfiles(id,2).catch(reason => {
          if (id < 0 || reason?.status !== 404) throw reason;
          return null;
        });
        if (request.current !== current) return;
        const profiles = new Map<number,RelativeProfile>(tree?.nodes.map(n => [n.memorial_id,n]));
        if (!profiles.has(id)) profiles.set(id,{memorial_id:id,name:person.name});
        let edges = tree?.edges;
        if (!edges) {
          const links = id > 0 ? await api.getRelationships(id) : [];
          if (request.current !== current) return;
          edges = links.map(link => {
            const target = link.related_memorial_id;
            if (!profiles.has(target)) profiles.set(target,{memorial_id:target,name:link.related_memorial_name ?? undefined});
            return {source:id,target,type:link.relationship_type,label:link.custom_label};
          });
        }
        setGraph(joinOak(id,{nodes:[...profiles.values()],edges}));
      } catch (reason) {
        if (request.current === current) setError(message(reason));
      }
    }
    void refresh();
    const sub = AppState.addEventListener("change", state => {
      if (state === "active") void refresh();
    });
    return () => { request.current++; sub.remove(); };
  }, [api, id, form, person.name]));

  async function load(target: number, name: string, fromSearch: boolean) {
    if (!graph || busy) return;
    setError("");
    setSearch(false);
    if (fromSearch && graph.nodes.some(n => n.memorial_id === target)) {
      setFocus(target);
      onChangeView(false);
      return;
    }
    const current = ++request.current;
    setBusy(true);
    try {
      const part = await api.getRelativeProfiles(fromSearch ? id : target,1,fromSearch ? target : undefined);
      if (request.current !== current) return;
      if (!part.edges || !part.nodes.some(n => n.memorial_id === target)) {
        onBranch(target,name);
        return;
      }
      const merged = joinOak(id,{nodes:part.nodes,edges:part.edges},graph);
      if (!merged.nodes.some(n => n.memorial_id === target)) {
        onBranch(target,name);
        return;
      }
      setGraph(merged);
      setFocus(target);
      if (fromSearch) onChangeView(false);
    } catch (reason) {
      if (request.current === current) setError(message(reason));
    } finally {
      if (request.current === current) setBusy(false);
    }
  }

  function select(member: Member) {
    if (busy) return;
    if (member.id === focus) {
      if (member.isCard) onBranch(member.id,member.fullName);
      else if (!node?.restricted) onOpen(member.id);
      return;
    }
    setFocus(member.id);
    if (listing) onChangeView(false);
  }

  if (form && node?.can_add_card) {
    return <CardForm api={api} node={node} editing={form === "edit"} onCancel={() => setForm(null)}
      onSaved={() => {
        if (focus !== id) onBranch(focus,node.name ?? "");
        setForm(null);
      }} />;
  }
  const tree = graph && layoutOak(graph,focus,person.tree_layout_json?.oakRows);

  return (<>
    {!!error && <>
      <ErrorText error={error} />
      <Button label="Обновить дерево" onPress={onRetry} />
    </>}
    {(!graph && !error || busy) && <ActivityIndicator accessibilityLabel="Загрузка родных" color={colors.primary} />}
    {graph && <View style={styles.toolbar}>
      {[false,true].map(list => (
        <Pressable key={String(list)} accessibilityRole="button"
          accessibilityState={{ selected: listing === list }}
          onPress={() => onChangeView(list)}
          style={[styles.mode, !list && styles.treeMode, listing === list && styles.active]}>
          <Text style={[s.text, styles.modeLabel, listing === list && styles.activeText]}>{list ? "Список" : "Семейное дерево"}</Text>
        </Pressable>
      ))}
      {node?.can_add_card !== undefined && <Pressable accessibilityRole="button" accessibilityLabel="Поиск по дереву"
        accessibilityState={{ expanded: search }} style={styles.help} onPress={() => setSearch(value => !value)}>
        <MaterialCommunityIcons name={search ? "close" : "magnify"} color={colors.primary} size={24} />
      </Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel="Обозначения"
        accessibilityState={{ expanded: legend }} style={styles.help} onPress={() => setLegend(value => !value)}>
        <MaterialCommunityIcons name="information-outline" color={colors.primary} size={24} />
      </Pressable>
    </View>}
    {legend && <View style={[s.card,{gap:5}]}>
      <Text style={s.text}>Разведите два пальца, чтобы приблизить дерево, или сведите их, чтобы отдалить. Перемещайте дерево одним пальцем. Нажмите на портрет, чтобы выбрать человека. Повторное нажатие откроет его страницу.</Text>
      <Text style={s.text}>Плюс открывает следующую ветвь. Старшие поколения у корней, дети выше. Сердце соединяет супругов и партнёров, разбитое сердце — бывших супругов.</Text>
      <Text style={s.text}>Приглушённый портрет означает, что известен год ухода. Родство не даёт доступа к закрытым материалам.</Text>
    </View>}
    {search && <FamilySearch api={api} root={rootId} onSelect={(target,name) => void load(target,name,true)} />}
    {tree && <>
      <View>
        <Text accessibilityRole="header" style={s.h2}>{tree.center.person.fullName}</Text>
        {!!tree.center.person.years && <Text style={s.subtitle}>{tree.center.person.years}</Text>}
      </View>
      {tree.points.length === 1
        ? <Empty title="Здесь пока нет родных" body={node?.can_add_card ? "Начните с одного человека. Достаточно указать родство и имя." : "Здесь появятся доступные вам родственники."} />
        : <FamilyOak onGesture={onGesture} api={api} tree={tree} listing={listing} busy={busy} onSelect={select}
            onExpand={p => void load(p.id,p.fullName,false)} />}
      {focus !== id && <Button secondary label={"В центр · " + person.name} onPress={() => setFocus(id)} />}
    </>}
      {node?.is_card && <>
        <Text style={s.text}>{node.is_living ? "Личная карточка живого родственника" : "Личная карточка"}
          {[node.birth_year, node.death_year].filter(Boolean).length
            ? " · " + [node.birth_year, node.death_year].filter(Boolean).join(" – ") : ""}
        </Text>
        {node.can_add_card && <Button secondary label="Изменить карточку" onPress={() => setForm("edit")} />}
        <ConvertCard api={api} node={node} onOpen={onConverted} />
      </>}
      {node?.restricted&&<Text style={s.subtitle}>Родство подтверждено. Для просмотра страницы нужен отдельный доступ.</Text>}
      {node && !node.restricted && focus > 0 && focus !== rootId &&
        <Button secondary label="Открыть страницу" onPress={() => onOpen(focus)} />}
      {node?.can_add_card && <>
        {focus>0&&<Button secondary label="Найти мемориал" onPress={()=>router.push(`/kin?source=${focus}`)}/>}
        <Text style={s.text}>Карточку видите только вы. Она бесплатна и не занимает место для мемориала.</Text>
        <Button label="Добавить родственника" onPress={() => setForm("create")} />
      </>}
    </>
  );
}

const styles = StyleSheet.create({
  toolbar: { ...s.row, gap: 6, marginHorizontal: -6, flexWrap: "wrap", paddingTop: 4 },
  mode: { alignSelf: "stretch", paddingHorizontal: 8, justifyContent: "center", minHeight: 46, borderRadius: 13, backgroundColor: colors.surface },
  treeMode: { flex: 1, minWidth: 104 },
  modeLabel: { textAlign: "center", lineHeight: 21, paddingVertical: 4 },
  active: { backgroundColor: colors.primary },
  activeText: { color: colors.bg, fontWeight: "600" },
  help: { minWidth: 46, minHeight: 46, alignItems: "center", justifyContent: "center" },
});
