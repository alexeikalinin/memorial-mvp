import React, { useEffect, useRef, useState } from "react";
import { useSession } from "../auth/session";
import { AppState, Modal, FlatList, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import type { MemorialSign, MobileApi, SignInput } from "../api/client";
import { candles, shades, species } from "../utils/memorialCover";
import { colors, styles as s } from "../theme";
import { Ornament } from "./MemorialCover";
import { Button, ErrorText, Field, message } from "./UI";

const choices = {
  candle: [
    { variant: "lantern", title: "Фонарь" },
    { variant: "pillar", title: "Свеча" },
    { variant: "memorial_glass", title: "Лампада" },
  ],
  flowers: [
    { variant: "lilies", flower_color: "white", title: "Лилии" },
    { variant: "roses", flower_color: "pink", title: "Розы" },
    { variant: "asters", flower_color: "purple", title: "Астры" },
  ],
};
const actions = { candle: "Зажечь свечу", flowers: "Оставить цветы" };
type Kind = keyof typeof actions;
const visitorKey = "vspomin.mobile.signVisitor";
async function guestVisitor() {
  const web = Platform.OS === "web";
  const saved = web ? localStorage.getItem(visitorKey) : await SecureStore.getItemAsync(visitorKey);
  if (saved) return saved;
  const uuid = Crypto.randomUUID();
  if (web) localStorage.setItem(visitorKey, uuid);
  else await SecureStore.setItemAsync(visitorKey, uuid);
  return uuid;
}

function Art({item, size}: {item: Pick<SignInput, "variant" | "flower_type" | "flower_color">; size: number}) {
  const candle = candles.indexOf(item.variant);
  const row = Math.max(0, species.indexOf(item.flower_type || item.variant));
  const color = Math.max(0, shades.indexOf(item.flower_color || "red"));
  return <Ornament size={size} flowers={candle < 0} cell={candle < 0 ? row * 6 + color : candle} />;
}

export function MemorialSigns({api, id, ownerId,historyOnly}: {historyOnly?:boolean;api: MobileApi; id: number; ownerId?: number | null}) {
  const { user } = useSession();
  const { width, fontScale } = useWindowDimensions();
  const narrow = (width - 44) / fontScale < 260;
  const stackOptions = (width - 82) / fontScale < 305;
  const owner = !!user && user.id === ownerId;
  const [kind, setKind] = useState<Kind | null>(null);
  const [choice, setChoice] = useState(0);
  const [items, setItems] = useState<MemorialSign[]>([]);
  const [name, setName] = useState("");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [list, setList] = useState<"active" | "history" | null>(null);
  const request = useRef(0);
  const sending = useRef(false);

  useEffect(() => {
    let disposed = false;
    const refresh = async () => {
      if (disposed || sending.current) return;
      const n = ++request.current;
      setItems(prev => prev.filter(item => Date.parse(item.expires_at) > Date.now()));
      try {
        const data = await api.activeSigns(id);
        if (disposed || n !== request.current) return;
        setItems(data.items);
        setFailed(false);
      } catch {
        if (!disposed && n === request.current) setFailed(true);
      }
    };
    void refresh();
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void refresh();
    }, 60000);
    const sub = AppState.addEventListener("change", state => { if (state === "active") void refresh(); });
    return () => { disposed = true; clearInterval(timer); sub.remove(); };
  }, [api, id, retry]);

  function select(next: Kind | null) {
    setChoice(0); setKind(next); setNotice(""); setError(""); setName(""); setComment("");
  }

  async function submit() {
    if (!kind || sending.current) return;
    sending.current = true;
    setBusy(true); setError(""); request.current++;
    const option = choices[kind][choice];
    try {
      const result = await api.leaveSign(id, {
        kind, variant: option.variant, display_name: name.trim(), comment: comment.trim(),
        ...("flower_color" in option ? { flower_type: option.variant, flower_color: option.flower_color } : {}),
      }, api.hasSession() ? undefined : await guestVisitor());
      setItems(prev => [result, ...prev.filter(item => item.id !== result.id)]);
      select(null);
      setNotice(result.already_active ? "Знак обновлён. Срок остался прежним." :
        kind === "candle" ? "Свеча зажжена на 24 часа." : "Цветы оставлены на 24 часа.");
      setRetry(n => n + 1);
    } catch (reason) { setError(message(reason)); }
    finally { sending.current = false; setBusy(false); }
  }

  return <View style={{gap: 10}}>
    {items.length > 0 || owner ? (
      <Pressable accessibilityRole="button"
        accessibilityLabel={items.length ? `Кто оставил знаки · ${items.length}` : "История знаков памяти"}
        onPress={() => setList(items.length ? "active" : "history")}
        style={({pressed}) => [styles.heading, pressed && {opacity:0.65}]}>
        <Text style={s.h2}>Знаки памяти</Text>
        <View style={styles.preview}>
          {items.slice(0, 3).map(item => <Art key={item.id} item={item} size={36} />)}
          {items.length > 3 && <Text style={[s.text, {color:colors.primary}]}>+{items.length - 3}</Text>}
          {!items.length && <MaterialCommunityIcons accessible={false} name="history" size={24} color={colors.primary} />}
          <MaterialCommunityIcons accessible={false} name="chevron-right" size={22} color={colors.primary} />
        </View>
      </Pressable>
    ) : <Text style={s.h2}>Знаки памяти</Text>}
    {historyOnly?null:!kind ? <>
      <View style={narrow ? styles.stack : styles.row}>
        {(["candle", "flowers"] as const).map(k =>
          <Pressable key={k} accessibilityRole="button" accessibilityLabel={actions[k]} onPress={() => select(k)}
            style={({pressed}) => [styles.tile, narrow && styles.stackedTile, pressed && styles.selected]}>
            <Art item={choices[k][0]} size={56} />
            <Text style={styles.label}>{actions[k]}</Text>
          </Pressable>)}
      </View>
      {!!notice && <Text accessibilityLiveRegion="polite" style={s.small}>{notice}</Text>}
    </> : <View style={s.card}>
      <Text style={s.label}>{actions[kind]}</Text>
      <View style={stackOptions ? styles.stack : styles.row}>
        {choices[kind].map((option, i) =>
          <Pressable key={option.variant} accessibilityRole="button" accessibilityLabel={option.title}
            accessibilityState={{selected: i === choice}} disabled={busy} onPress={() => setChoice(i)}
            style={[styles.tile, stackOptions && styles.stackedTile, choice === i && styles.selected]}>
            <Art item={option} size={48} /><Text style={styles.label}>{option.title}</Text>
          </Pressable>)}
      </View>
      <Field label="Ваше имя · необязательно" maxLength={80} editable={!busy} value={name} onChangeText={setName} />
      <Field label="Несколько слов · необязательно" maxLength={500} editable={!busy} value={comment} onChangeText={setComment} />
      <Text style={s.small}>Знак и подпись видны посетителям 24 часа и сохраняются в журнале владельца. Повторный выбор заменит ваш знак этого вида без продления срока.</Text>
      <ErrorText error={error} />
      <Button label={actions[kind]} onPress={() => void submit()} busy={busy} />
      <Button secondary label="Отмена" disabled={busy} onPress={() => select(null)} />
    </View>}
    {failed && <Button secondary label="Загрузить знаки повторно" onPress={() => setRetry(n => n + 1)} />}
    {(list === "active" || (owner && list === "history")) &&
      <SignList api={api} id={id} active={items} history={list === "history"}
        toggle={owner ? () => setList(list === "history" ? "active" : "history") : undefined}
        close={() => setList(null)} />}
  </View>;
}

const variants: Record<string, string> = {
  classic:"Классическая свеча", taper:"Тонкая свеча", votive:"Свеча в стакане",
  lantern:"Фонарь", lampada:"Лампада", pillar:"Свеча", beeswax:"Восковая свеча",
  tea_light:"Чайная свеча", memorial_glass:"Поминальная свеча", oil_lamp:"Масляная лампа",
  carnations:"Гвоздики", roses:"Розы", chrysanthemums:"Хризантемы", lilies:"Лилии",
  asters:"Астры", gerberas:"Герберы",
};

function SignList({api, id, active, history, toggle, close}: {
  api: MobileApi; id: number; active: MemorialSign[]; history: boolean; toggle?: () => void; close: () => void;
}) {
  const { height, fontScale } = useWindowDimensions();
  const compact = height / fontScale < 450;
  const [page, setPage] = useState<{items: MemorialSign[]; total: number}>({items: [], total: 0});
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(history);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!history) return;
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [history]);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!history) return;
    let live = true;
    api.signJournal(id, offset).then(result => {
      if (live) setPage(prev => ({total: result.total, items: offset ? [...prev.items, ...result.items] : result.items}));
    }).catch(reason => {
      if (live) setError(message(reason));
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [api, id, history, offset, attempt]);
  const data = history ? page.items : active;
  return <Modal visible transparent animationType="fade" onRequestClose={close}>
    <View style={styles.scrim}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} />
      <View style={[styles.dialog, compact && styles.compact]} accessibilityViewIsModal>
        <View style={styles.row}>
          <Text style={[compact ? s.text : s.h2, s.grow]}>Кто оставил знаки</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Закрыть" onPress={close} style={styles.close}>
            <Text style={{color:colors.primary,fontSize:28}}>×</Text>
          </Pressable>
        </View>
        <View style={styles.filters}>
          <Text style={s.small}>{history ? (loading && !offset ? "" : `Всего · ${page.total}`) : `За сутки · ${active.length}`}</Text>
          {toggle && <Pressable accessibilityRole="button" accessibilityLabel="За всё время"
            accessibilityState={{expanded:history}} onPress={() => {
              setOffset(0);
              setPage({items:[],total:0});
              setError("");
              setLoading(!history);
              setNow(Date.now());
              toggle();
            }} style={styles.toggle}>
            <Text style={[s.text, {color:colors.primary,flexShrink:1}]}>За всё время</Text>
            <MaterialCommunityIcons accessible={false} name={history ? "chevron-up" : "chevron-down"} size={20} color={colors.primary} />
          </Pressable>}
        </View>
        <FlatList key={history ? "history" : "active"} data={data} keyExtractor={item => String(item.id)} nestedScrollEnabled
          style={{flexShrink:1}} initialNumToRender={8}
          renderItem={({item}) => <View style={styles.entry}>
            <Art item={item} size={42} />
            <View style={s.grow}>
              <Text style={s.label}>{item.display_name || "Анонимный посетитель"}</Text>
              <Text style={s.text}>{variants[item.flower_type || item.variant] || (item.kind === "candle" ? "Свеча" : "Цветы")}</Text>
              {!!item.comment && <Text style={s.text}>{item.comment}</Text>}
              <Text style={s.small}>{new Date(item.created_at).toLocaleString("ru-RU", {day:"numeric", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit"})}
                {history && (Date.parse(item.expires_at) > now ? " · Активно" : " · Завершено")}</Text>
            </View>
          </View>}
          ListEmptyComponent={!loading && !error ? <Text style={s.text}>Пока нет знаков памяти.</Text> : undefined}
          ListFooterComponent={loading ? <Text style={s.text}>Загрузка…</Text> : error ?
            <><ErrorText error={error} /><Button label="Повторить" onPress={() => {setError(""); setLoading(true); setAttempt(n => n+1);}} /></> :
            page.total > data.length ? <Button secondary label="Показать ещё" onPress={() => {setLoading(true); setOffset(data.length);}} /> : undefined}
        />
      </View>
    </View>
  </Modal>;
}
const styles = StyleSheet.create({
  heading: { flexDirection:"row", flexWrap:"wrap", alignItems:"center", justifyContent:"space-between", minHeight:48, columnGap:6 },
  preview: { flexDirection:"row", alignItems:"center", minHeight:48, gap:2 },
  filters: { flexDirection:"row", flexWrap:"wrap", justifyContent:"space-between", alignItems:"center", columnGap:6 },
  toggle: { flexDirection:"row", minHeight:44, maxWidth:"100%", alignItems:"center", gap:4 },
  stack: { gap:8 },
  compact: { maxHeight:"92%", padding:10, gap:4 },
  scrim: { flex:1, backgroundColor:"#000a", paddingHorizontal:16, justifyContent:"center", alignItems:"center" },
  dialog: { width:"100%", maxWidth:580, maxHeight:"82%", padding:18, gap:10, backgroundColor:colors.surface, borderRadius:20, borderWidth:1, borderColor:colors.border },
  entry: { flexDirection:"row", gap:12, borderTopWidth:1, borderColor:colors.border, paddingVertical:14 },
  close: { width:44, height:44, alignItems:"center", justifyContent:"center", backgroundColor:colors.warm, borderRadius:22 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  stackedTile: { flex:0, flexDirection:"row", paddingHorizontal:8 },
  tile: { flex:1, minWidth: 0, alignSelf: "stretch", alignItems: "center", justifyContent: "center", backgroundColor: colors.surface,
    paddingHorizontal: 2, paddingVertical: 9, borderRadius: 16, borderWidth: 1, borderColor: colors.border, gap: 5 },
  selected: { backgroundColor: colors.warm, borderColor: colors.primary },
  label: { flexShrink:1, color: colors.text, textAlign: "center", fontSize: 15, fontWeight: "500" },
});
