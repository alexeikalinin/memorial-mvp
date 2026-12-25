import { Bell, Favorite } from "../components/Hub";
import { Choices } from "../components/KinSearch";
import { roles } from "../utils/kin";
import { FamilyCinema } from "../components/FirstAlbum";
import { PrivateImage } from "../components/MediaPlayers";
import React, { useCallback, useRef, useState } from "react";
import {
  AppState,
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import Icon from "@expo/vector-icons/MaterialCommunityIcons";
import { router, useLocalSearchParams, useFocusEffect } from "expo-router";
import type { MobileApi, User, Memorial } from "../api/client";
import {
  Button,
  ErrorText,
  Logo,
  Screen,
  message,
} from "../components/UI";
import { styles as s, colors } from "../theme";
import { albumColumns, albumYears, filterMemorials, listDates, listName } from "../utils/memorialList";

function ListPortrait({ api, item, album = false }: { api: MobileApi; item: Memorial; album?: boolean }) {
  const [failed, setFailed] = useState(false);
  const initials = item.name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("").toUpperCase();
  const fallback = <Text maxFontSizeMultiplier={1.15} style={[styles.initials, album && styles.albumInitials]}>{initials}</Text>;
  return (
    <View style={[styles.oval, album && styles.frame]}>
      <View style={[styles.portrait, album && styles.albumPortrait]}>
        {(item.cover_photo_id || item.cover_photo_url) && !failed ? (
          <PrivateImage accessible={false} source={api.coverPortraitSource(item.id, [item.cover_photo_id, item.updated_at].join("-"))}
            onError={() => setFailed(true)} fallback={fallback} style={album ? styles.albumPhoto : styles.photo} />
        ) : fallback}
      </View>
    </View>
  );
}

export function MemorialListScreen({
  api,
  user,
  onOpen,
  onMemories,
  onCreate,
  onProfile,
}: {
  api: MobileApi;
  user: User;
  onOpen: (id: number) => void;
  onMemories: (id: number) => void;
  onCreate: () => void;
  onProfile: () => void;
}) {
  const {album:initial}=useLocalSearchParams<{album?:string}>();
  const [mode,setMode]=useState<"mine"|"shared"|"favorites"|"all">(initial==="favorites"?"favorites":"all");
  const [favorites,setFavorites]=useState<{id:number;name:string}[]>([]);
  const [favoriteError,setFavoriteError]=useState("");
  const [items, setItems] = useState<Memorial[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [search, setSearch] = useState("");
  const [cinema, setCinema] = useState<boolean | null>(null);
  const generation = useRef(0);
  const load = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    try {
      void api.favorites().then(rows=>{if(request===generation.current){setFavorites(rows);setFavoriteError("")}})
        .catch(e=>{if(request===generation.current){setFavorites([]);setFavoriteError(message(e))}});
      const items = await api.listMemorials(user);
      if (request !== generation.current) return;
      setItems(items);
      setCinema(current => current ?? (!items.length&&initial!=="favorites"));
      setError("");
    } catch (e) {
      if (request === generation.current) setError(message(e));
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [api, user, initial]);
  useFocusEffect(
    useCallback(() => {
      void load();
      const sub = AppState.addEventListener("change", (state) => {
        if (state === "active") void load();
      });
      return () => {
        generation.current++;
        sub.remove();
      };
    }, [load]),
  );
  const visible = filterMemorials(items.filter(p=>mode==="all"||(mode==="mine"?p.current_user_role==="owner":mode==="shared"&&p.current_user_role!=="owner")), search);
  const { width, fontScale } = useWindowDimensions();
  const columns = albumColumns(width, fontScale);
  const album = items.length > 1;
  return (
    <Screen refreshing={loading && items.length > 0} onRefresh={() => void load()}>
      <View style={[s.row, { justifyContent: "space-between" }]}>
        <Logo />
        <Bell/>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Открыть профиль"
          onPress={onProfile}
          style={{
            width: 46,
            height: 46,
            borderRadius: 23,
            backgroundColor: colors.warm,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text maxFontSizeMultiplier={1.5} style={{ fontSize: 18, color: colors.primary }}>
            {(user.full_name || user.email || "Я").slice(0, 1).toUpperCase()}
          </Text>
        </Pressable>
      </View>
      <Button secondary label="Найти мемориал" onPress={()=>router.push("/kin")}/>
      <View style={styles.controls}>
        <View style={[s.row, { justifyContent: "space-between", flexWrap: "wrap", gap: 6 }]}>
          <View style={[s.row, { gap: 8, maxWidth: "100%", flexWrap: "wrap" }]}>
            <Text accessibilityRole="header" style={styles.heading}>Мемориалы</Text>
            {album && <Text style={styles.count}>{items.length}</Text>}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="+ Создать страницу"
            onPress={onCreate} style={({ pressed }) => [styles.create, pressed && styles.pressed]}>
            <Text style={styles.action}>+ Создать</Text>
          </Pressable>
        </View>
        <Choices<typeof mode> label="Альбом" options={[["all","Все"],["mine","Мои"],["shared","Доступные"],["favorites","Избранное"]]} value={mode} onSelect={v=>{setMode(v);setSearch("")}}/>
        {!!items.length && mode!=="favorites" && (
          <View style={[s.input, styles.search]}>
            <Icon name="magnify" size={20} color={colors.primary} />
            <TextInput keyboardAppearance="dark" accessibilityLabel="Поиск по имени, девичьей фамилии или году"
              style={[s.grow, styles.query]} placeholderTextColor={colors.muted}
              placeholder="Имя, фамилия или год" value={search}
              autoCorrect={false} returnKeyType="search" onChangeText={setSearch} />
            {!!search && (
              <Pressable accessibilityRole="button" accessibilityLabel="Очистить поиск"
                style={styles.clear} onPress={() => setSearch("")}>
                <Text style={styles.arrow}>×</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>
      {mode==="favorites"&&<>
        <ErrorText error={favoriteError}/>
        {!!favoriteError&&<Button label="Обновить избранное" onPress={()=>void load()}/>}
        {!loading&&!favoriteError&&!favorites.length&&<Text style={s.text}>Сохраняйте мемориалы из поиска или со страницы близкого.</Text>}
        {favorites.map(row=><View key={row.id} style={s.card}>
          <Button label={row.name} onPress={()=>onOpen(row.id)}/>
          <Favorite id={row.id} initial onChange={()=>setFavorites(rows=>rows.filter(item=>item.id!==row.id))}/>
        </View>)}
      </>}
      <ErrorText error={error} />
      {loading && !items.length ? <View style={[s.row, {gap: 10}]}>
        <ActivityIndicator accessibilityLabel="Загрузка страниц" color={colors.primary} />
        <Text style={[s.small, s.grow]}>Загружаем семейный альбом…</Text>
      </View> : null}
      {Boolean(error) && (
        <Button
          secondary
          label="Повторить загрузку"
          onPress={() => void load()}
        />
      )}
      {!loading && !error && !items.length && mode!=="favorites" && (
        <View style={s.card}>
          <Text style={s.h2}>С кого начнём?</Text>
          <Button label="Создать страницу" onPress={onCreate} />
          <Button secondary label="Смотреть знакомство" onPress={() => setCinema(true)} />
        </View>
      )}
      {cinema && <FamilyCinema onClose={() => setCinema(false)} onCreate={onCreate} />}
      {mode!=="favorites" && !!items.length && !visible.length && (
        <Text accessibilityLiveRegion="polite" style={s.text}>Совпадений нет. Попробуйте другую фамилию или год.</Text>
      )}
      {album && !!visible.length && (
        <View style={styles.album}>
          {Array.from({ length: Math.ceil(visible.length / columns) }, (_, row) => (
            <View key={row} style={styles.albumRow}>
              {Array.from({ length: columns }, (_, column) => {
                const item = visible[row * columns + column];
                if (!item) return <View key={`empty-${column}`} style={s.grow} />;
                const years = albumYears(item);
                const name = listName(item);
                const role = item.current_user_role === "editor" ? "Редактор"
                  : item.current_user_role === "viewer" ? roles.viewer : "";
                const files = item.media_count || 0;
                return (
                  <View key={item.id} style={styles.card}>
                    <Pressable accessibilityRole="button"
                      accessibilityLabel={[name, listDates(item), role, files ? `Файлы: ${files}` : ""].filter(Boolean).join(", ")}
                      onPress={() => onOpen(item.id)}
                      style={({ pressed }) => [styles.cardBody, pressed && styles.pressed]}>
                      <ListPortrait key={`${item.cover_photo_id}:${item.updated_at}`} api={api} item={item} album />
                      <Text style={styles.albumName}>{name}</Text>
                      {(!!years || files > 0) && (
                        <View style={styles.metadata}>
                          {!!years && <Text style={styles.years}>
                            {!!(item.death_date||item.death_year_only) && <Icon name="candle" size={14} />} {years}
                          </Text>}
                          {files > 0 && <Text style={styles.files}><Icon name="image-outline" size={14} /> {files}</Text>}
                        </View>
                      )}
                      {!!role && <Text style={styles.role}>{role}</Text>}
                    </Pressable>
                    <Pressable accessibilityRole="button"
                      accessibilityLabel={`Воспоминания, ${name}, ${item.memories_count || 0}`}
                      onPress={() => onMemories(item.id)}
                      style={({ pressed }) => [styles.book, pressed && styles.pressed]}>
                      <Icon name="book-open-variant" size={18} color={colors.primary} />
                      {!!item.memories_count && <Text style={styles.years}>{item.memories_count}</Text>}
                    </Pressable>
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      )}
      {!album && !!visible.length && (
        <View style={styles.list}>
          {visible.map((item, index) => {
            const name = listName(item);
            const dates = listDates(item);
            const role = item.current_user_role === "editor" ? "Редактор"
              : item.current_user_role === "viewer" ? roles.viewer : "";
            return (
              <Pressable key={item.id} accessibilityRole="button"
                accessibilityLabel={[name, dates, role].filter(Boolean).join(", ")}
                onPress={() => onOpen(item.id)}
                style={({ pressed }) => [s.row, styles.entry, index > 0 && styles.divider, pressed && styles.pressed]}>
                <ListPortrait key={`${item.cover_photo_id}:${item.updated_at}`} api={api} item={item} />
                <View style={s.grow}>
                  <Text style={styles.name}>{name}</Text>
                  {!!dates && <Text style={styles.dates}>{dates}</Text>}
                  {!!role && <Text style={s.small}>{role}</Text>}
                </View>
                <Text style={styles.arrow}>›</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </Screen>
  );
}


const styles = StyleSheet.create({
  controls: { gap: 10 },
  count: { backgroundColor: colors.warm, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 5, color: colors.primary, overflow: "hidden" },
  album: { marginHorizontal: -10, gap: 8 },
  albumRow: { flexDirection: "row", gap: 8 },
  card: { ...s.grow, borderWidth: 1, borderColor: colors.border, borderRadius: 16, backgroundColor: colors.surface, overflow: "hidden" },
  cardBody: { flex: 1, paddingHorizontal: 7, paddingVertical: 12, alignItems: "center", gap: 5 },
  frame: { width: 76, height: 76, borderRadius: 38, borderWidth: 1, borderColor: colors.accent, padding: 3, backgroundColor: colors.bg, marginBottom: 3 },
  albumPortrait: { backgroundColor: colors.warm, borderRadius: 34, overflow: "hidden", transform: [] },
  albumPhoto: { width: 68, height: 68, transform: [{scaleX: 1.25}] },
  albumInitials: { ...s.h2, color: colors.primary, fontSize: 20, fontWeight: "400", transform: [{scaleX: 1.25}] },
  albumName: { ...s.h2, fontSize: 17, lineHeight: 21, textAlign: "center" },
  metadata: { flexDirection: "row", justifyContent: "center", flexWrap: "wrap", columnGap: 6 },
  years: { color: colors.primary, fontSize: 14, lineHeight: 19, textAlign: "center" },
  files: { color: colors.muted, fontSize: 14, lineHeight: 19 },
  role: { color: colors.muted, fontSize: 14, textAlign: "center" },
  book: { ...s.row, minHeight: 44, paddingVertical: 5, gap: 6, justifyContent: "center",
    borderTopWidth: 1, borderTopColor: colors.border, flexWrap: "wrap" },
  heading: { ...s.h2, fontSize: 24 },
  create: { minHeight: 44, paddingHorizontal: 10, borderRadius: 12, justifyContent: "center" },
  action: { color: colors.primary, fontWeight: "600", fontSize: 16 },
  search: { padding: 0, paddingLeft: 12, gap: 8, flexDirection: "row", alignItems: "center" },
  query: { minHeight: 48, paddingVertical: 8, color: colors.text, fontSize: 16 },
  clear: { width: 46, minHeight: 46, justifyContent: "center", alignItems: "center" },
  list: { borderWidth: 1, borderColor: colors.border, borderRadius: 15, backgroundColor: colors.surface, overflow: "hidden" },
  entry: { paddingHorizontal: 10, paddingVertical: 8, minHeight: 68, gap: 8 },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.warm },
  oval: { width: 52, height: 52, marginHorizontal: -4, borderRadius: 26, overflow: "hidden",
    backgroundColor: colors.warm, transform: [{ scaleX: 0.8 }] },
  portrait: { flex: 1, alignItems: "center", justifyContent: "center", transform: [{ scaleX: 1.25 }] },
  photo: { width: 52, height: 52 },
  initials: { fontSize: 16, fontWeight: "600", color: colors.primary },
  name: { ...s.h2, fontSize: 19, lineHeight: 24 },
  dates: { fontSize: 15, lineHeight: 21, color: colors.muted },
  arrow: { fontSize: 24, color: colors.primary },
});
