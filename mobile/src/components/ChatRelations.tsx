import React, { useState } from "react";
import { Text, View } from "react-native";
import { relationLabels, type ChatMember, type ChatRelation, type MobileApi } from "../api/client";
import { useSession } from "../auth/session";
import { styles as s } from "../theme";
import { Button, ErrorText, message } from "./UI";

const choices: ChatRelation[] = [null, ...(Object.keys(relationLabels) as (keyof typeof relationLabels)[])];
const label = (value?: ChatRelation) => value ? relationLabels[value] : "Нейтрально";

export function ChatRelations({ api, id, ownerId }: { api: MobileApi; id: number; ownerId?: number }) {
  const { user } = useSession();
  const [members, setMembers] = useState<ChatMember[] | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!user || user.id !== ownerId) return null;

  async function load() {
    setError("");
    setBusy(true);
    try {
      setMembers(await api.chatMembers(id));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  async function save(userId: number, relation: ChatRelation) {
    setBusy(true);
    setError("");
    try {
      const updated = await api.setChatRelation(id, userId, relation);
      setMembers(list => list?.map(m => m.user_id === userId ? updated : m) ?? null);
      setEditing(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={s.card}>
      <Button secondary busy={busy} label={members ? "Скрыть родство в чате" : "Настроить родство в чате"}
        onPress={() => {
          if (!members) return void load();
          setMembers(null);
          setEditing(null);
          setError("");
        }} />
      <ErrorText error={error} />
      {members && <>
        <Text style={s.text}>Кем участник приходится человеку на странице? После подтверждения почты участник сам выберет в чате обращение на «ты» или на «вы». По умолчанию обращение нейтральное. Если есть сомнения, оставьте нейтральное обращение.</Text>
        {!members.length && <Text style={s.small}>Пока нет участников с доступом.</Text>}
        {members.map(m => <View key={m.user_id} style={s.card}>
          <Text style={s.text}>{m.user_email}</Text>
          {m.chat_relation === undefined
            ? <Text style={s.small}>На этой версии сервера настройка пока недоступна.</Text>
            : <Button secondary disabled={busy}
                label={editing === m.user_id ? "Отмена" : "Родство · " + label(m.chat_relation)}
                onPress={() => { setError(""); setEditing(editing === m.user_id ? null : m.user_id); }} />}
          {editing === m.user_id && choices.map(value => (
            <Button key={value ?? "neutral"} secondary={value !== m.chat_relation}
              label={(value === m.chat_relation ? "Выбрано · " : "") + label(value)}
              disabled={busy || value === m.chat_relation} onPress={() => void save(m.user_id, value)} />
          ))}
        </View>)}
      </>}
    </View>
  );
}
