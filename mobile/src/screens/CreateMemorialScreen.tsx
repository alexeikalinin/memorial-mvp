import type { KinResult } from "../utils/kin";
import { router } from "expo-router";
import { Proposal } from "../components/KinSearch";
import { PersonFields } from "../components/PersonFields";
import { personDraft, personPayload } from "../utils/personForm";
import React, { useState } from "react";
import { Switch, Text, View } from "react-native";
import type { MobileApi } from "../api/client";
import { Button, ErrorText, Screen, message } from "../components/UI";
import { styles as s, colors } from "../theme";
export function CreateMemorialScreen({
  api,
  onCreated,
  onBack,
}: {
  api: MobileApi;
  onCreated: (id: number) => void;
  onBack: () => void;
}) {
  const [draft,setDraft]=useState(personDraft()),
    [warning, setWarning] = useState<{key: string; rows: KinResult[]}>(),
    [selected, setSelected] = useState<KinResult>(),
    [sent, setSent] = useState(""),
    [isPublic, setPublic] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const key=JSON.stringify(draft);
  const duplicates = warning?.key === key ? warning.rows : [];
  const create = async (confirmed = false) => {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const data=personPayload(draft);
      if(!confirmed && data.birth_date && data.death_date && data.birth_city){
        const rows=await api.kinMatches({name:data.name,birth_city:data.birth_city,birth_date:data.birth_date.slice(0,10),death_date:data.death_date.slice(0,10)});
        if (rows.length) {
          setSelected(undefined);
          setWarning({ key, rows });
          return;
        }
      }
      const person = await api.createMemorial({
        ...data,
        is_public: isPublic,
      });
      onCreated(person.id);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen title="Новая страница" onBack={onBack}>
      <Text style={s.title}>С чего начнётся история?</Text>
      <Text style={s.subtitle}>
        Укажите имя и место рождения. Фотографии и воспоминания можно добавить позже.
      </Text>
      <PersonFields value={draft} busy={busy} onChange={v=>{setDraft(v);setError("");setSelected(undefined);setWarning(undefined)}}/>
      <View style={[s.card, s.row]}>
        <View style={s.grow}>
          <Text style={s.text}>Публичная страница</Text>
          <Text style={s.small}>{isPublic ? "Страницу можно открыть по ссылке. Место рождения будет видно в поиске, если страница появится в выдаче." : "Страница закрыта. Вы решаете, кому дать доступ."}</Text>
        </View>
        <Switch
          accessibilityLabel="Публичная страница"
          disabled={busy}
          value={isPublic}
          onValueChange={setPublic}
          trackColor={{ true: colors.primary }}
        />
      </View>
      <ErrorText error={error} />
      {duplicates.length ? (
        <View style={s.card}>
          <Text accessibilityLiveRegion="polite" style={s.h2}>Такой мемориал уже есть</Text>
          <Text style={s.text}>Совпадают имя, обе даты и место рождения. Проверьте страницу перед созданием второй.</Text>
          {sent === key ? (
            <Button label="Заявка отправлена · К отправленным" onPress={() => router.push("/notifications?tab=outbox")} />
          ) : selected && duplicates.includes(selected) ? (
            <Proposal api={api} target={selected} pages={[]} back={() => setSelected(undefined)}
              done={() => {setSent(key); setSelected(undefined);}} />
          ) : duplicates.map(row => (
            <Button key={row.id} disabled={busy}
              label={(row.owned ? "Моя страница" : row.is_public ? "Открыть мемориал" : "Запросить доступ") + " · " + row.name}
              onPress={() => row.owned || row.is_public ? router.push(`/m/${row.id}`) : setSelected(row)} />
          ))}
          {(!selected || !duplicates.includes(selected)) && <Button secondary
            label="Это другой человек · Создать страницу" busy={busy} onPress={() => void create(true)} />}
        </View>
      ) : <Button
        label="Создать страницу"
        onPress={() => void create()}

        busy={busy}
      />}
    </Screen>
  );
}
