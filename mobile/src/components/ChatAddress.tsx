import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { ApiError, type ChatPreferences, type MobileApi } from "../api/client";
import { styles as s } from "../theme";
import { Button, ErrorText, Field, message } from "./UI";

type Mode = ChatPreferences["mode"];
const modes: Mode[] = ["neutral", "informal", "formal"];
const labels = { neutral: "Нейтрально", informal: "На «ты»", formal: "На «вы»" };

function unavailable(e: unknown) {
  return e instanceof ApiError && [403, 404, 405].includes(e.status);
}

export function ChatAddress({ api, id }: { api: MobileApi; id: number }) {
  const [current, setCurrent] = useState<ChatPreferences | null>(null);
  const [mode, setMode] = useState<Mode>("neutral");
  const [name, setName] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    api.chatPreferences(id).then(
      result => { if (active && result.eligible) setCurrent(result); },
      e => { if (active && !unavailable(e)) setError(message(e)); },
    );
    return () => { active = false; };
  }, [api, id, retry]);

  if (!current) return error ? (
    <View style={s.card}>
      <ErrorText error={error} />
      <Button secondary label="Загрузить настройки обращения ещё раз"
        onPress={() => { setError(""); setRetry(n => n + 1); }} />
    </View>
  ) : null;

  async function save() {
    setSaving(true);
    setError("");
    try {
      const result = await api.setChatPreferences(id, mode, name);
      setCurrent(result.eligible ? result : null);
      setEditing(false);
    } catch (e) {
      if (unavailable(e)) setCurrent(null);
      else if (e instanceof ApiError && e.status === 422)
        setError("Введите имя без цифр и эмодзи. Допустимы буквы, пробелы, дефис, точка и апостроф.");
      else setError(message(e));
    } finally {
      setSaving(false);
    }
  }

  if (!editing) return (
    <Button secondary label={["Обращение ко мне", labels[current.mode], current.nickname].filter(Boolean).join(" · ")}
      onPress={() => {
        setMode(current.mode);
        setName(current.nickname ?? "");
        setEditing(true);
      }} />
  );

  return (
    <View style={s.card}>
      <Text style={s.h2}>Как к вам обращаться?</Text>
      <Text style={s.text}>Настройка действует только для вас в этом чате.</Text>
      {modes.map(value => (
        <Button key={value} secondary={value !== mode} disabled={saving}
          label={(value === mode ? "Выбрано · " : "") + labels[value]}
          onPress={() => setMode(value)} />
      ))}
      {mode === "neutral" ? (
        <Text style={s.small}>Без личного обращения. При сохранении указанное здесь имя удалится.</Text>
      ) : (
        <Field label="Как вас называть (необязательно)" value={name}
          maxLength={48} editable={!saving} onChangeText={setName} />
      )}
      <ErrorText error={error} />
      <Button label="Сохранить обращение" busy={saving} onPress={() => void save()} />
      <Button secondary label="Отмена" disabled={saving}
        onPress={() => { setEditing(false); setError(""); }} />
    </View>
  );
}
