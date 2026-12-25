import type { KinResult } from "../utils/kin";
import { router } from "expo-router";
import { CheckOption, Proposal, SimilarPages } from "../components/KinSearch";
import { DateField } from "../components/DateField";
import { personDates } from "../utils/personDates";
import { GenderSelect } from "../components/GenderSelect";
import React, { useState } from "react";
import { Switch, Text, View } from "react-native";
import type { MobileApi } from "../api/client";
import { Button, ErrorText, Field, Screen, message } from "../components/UI";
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
  const [name, setName] = useState(""),
    [gender, setGender] = useState<"male"|"female"|null>(null),
    [city, setCity] = useState(""),
    [unknown, setUnknown] = useState(false),
    [warning, setWarning] = useState<{key: string; rows: KinResult[]}>(),
    [selected, setSelected] = useState<KinResult>(),
    [sent, setSent] = useState(""),
    [description, setDescription] = useState(""),
    [maiden, setMaiden] = useState(""),
    [birth, setBirth] = useState(""),
    [death, setDeath] = useState(""),
    [isPublic, setPublic] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const birthCity = unknown ? "" : city.trim();
  const key = JSON.stringify([name.trim(), birthCity, birth, death]);
  const duplicates = warning?.key === key ? warning.rows : [];
  const create = async (confirmed = false) => {
    if (busy || !name.trim() || (!birthCity && !unknown)) return;
    setError("");
    setBusy(true);
    try {
      const dates = personDates(birth, death);
      if (!confirmed && birth && death && birthCity) {
        const rows = await api.kinMatches({
          name: name.trim(), birth_city: birthCity, birth_date: birth, death_date: death,
        });
        if (rows.length) {
          setSelected(undefined);
          setWarning({ key, rows });
          return;
        }
      }
      const person = await api.createMemorial({
        birth_city: birthCity,
        name: name.trim(),
        description: description.trim() || undefined,
        gender,
        maiden_name: gender === "female" ? maiden.trim() || null : null,
        ...dates,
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
      <Field label="Имя и фамилия" value={name} onChangeText={setName} maxLength={255} editable={!busy} />
      {!duplicates.length && <SimilarPages api={api} name={name}/>}
      <Field label="Город или село рождения" value={city} onChangeText={setCity}
        maxLength={100} editable={!busy && !unknown} />
      <CheckOption label="Место рождения неизвестно" checked={unknown} disabled={busy} onChange={setUnknown} />
      <GenderSelect value={gender} onChange={setGender} />
      {gender === "female" && <Field label="Девичья фамилия · необязательно" value={maiden}
        maxLength={255} editable={!busy} onChangeText={setMaiden} />}
      <DateField label="Дата рождения · необязательно" value={birth} editable={!busy}
        onChangeText={value => {setBirth(value); setError("");}} />
      <DateField label="Дата ухода · если применимо" value={death} editable={!busy}
        onChangeText={value => {setDeath(value); setError("");}} />
      <Text style={s.small}>Для живого человека оставьте дату ухода пустой.</Text>
      <Field label="О человеке" multiline value={description} editable={!busy} onChangeText={setDescription} />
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
            <Button label="Заявка отправлена · К исходящим" onPress={() => router.push("/kin?tab=outbox")} />
          ) : selected && duplicates.includes(selected) ? (
            <Proposal api={api} target={selected} pages={[]} back={() => setSelected(undefined)}
              done={() => {setSent(key); setSelected(undefined);}} />
          ) : duplicates.map(row => (
            <Button key={row.id} disabled={busy}
              label={(row.owned ? "Моя страница" : "Запросить доступ") + " · " + row.name}
              onPress={() => row.owned ? router.push(`/m/${row.id}`) : setSelected(row)} />
          ))}
          {(!selected || !duplicates.includes(selected)) && <Button secondary
            label="Это другой человек · Создать страницу" busy={busy} onPress={() => void create(true)} />}
        </View>
      ) : <Button
        label="Создать страницу"
        onPress={() => void create()}
        disabled={!name.trim() || (!birthCity && !unknown)}
        busy={busy}
      />}
    </Screen>
  );
}
