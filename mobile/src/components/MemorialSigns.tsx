import React, { useEffect, useRef, useState } from "react";
import { AppState, Platform, Pressable, StyleSheet, Text, View } from "react-native";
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

export function MemorialSigns({api, id}: {api: MobileApi; id: number}) {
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
  const [expanded, setExpanded] = useState(false);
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
    <Text style={s.h2}>Знаки памяти</Text>
    {!kind ? <>
      <View style={styles.row}>
        {(["candle", "flowers"] as const).map(k =>
          <Pressable key={k} accessibilityRole="button" accessibilityLabel={actions[k]} onPress={() => select(k)}
            style={({pressed}) => [styles.tile, pressed && styles.selected]}>
            <Art item={choices[k][0]} size={56} />
            <Text style={styles.label}>{actions[k]}</Text>
          </Pressable>)}
      </View>
      <Text accessibilityLiveRegion="polite" style={s.small}>{notice || "Свеча и цветы останутся на странице на 24 часа."}</Text>
    </> : <View style={s.card}>
      <Text style={s.label}>{actions[kind]}</Text>
      <View style={styles.row}>
        {choices[kind].map((option, i) =>
          <Pressable key={option.variant} accessibilityRole="button" accessibilityLabel={option.title}
            accessibilityState={{selected: i === choice}} disabled={busy} onPress={() => setChoice(i)}
            style={[styles.tile, choice === i && styles.selected]}>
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
    {items.slice(0, expanded ? items.length : 3).map(item =>
      <View style={styles.row} key={item.id}>
        <Art item={item} size={46} />
        <View style={s.grow}>
          <Text style={s.text}>{item.display_name || (item.kind === "candle" ? "Свеча" : "Цветы")}</Text>
          {!!item.comment && <Text style={s.text}>{item.comment}</Text>}
          <Text style={s.small}>До {new Date(item.expires_at).toLocaleString("ru-RU", {day:"numeric", month:"long", hour:"2-digit", minute:"2-digit"})}</Text>
        </View>
      </View>)}
    {items.length > 3 && <Button secondary label={expanded ? "Свернуть" : "Показать все знаки"} onPress={() => setExpanded(!expanded)} />}
  </View>;
}
const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  tile: { flex: 1, alignSelf: "stretch", alignItems: "center", justifyContent: "center", backgroundColor: colors.surface,
    paddingHorizontal: 2, paddingVertical: 9, borderRadius: 16, borderWidth: 1, borderColor: colors.border, gap: 5 },
  selected: { backgroundColor: colors.warm, borderColor: colors.primary },
  label: { color: colors.text, textAlign: "center", fontSize: 15, fontWeight: "500" },
});
