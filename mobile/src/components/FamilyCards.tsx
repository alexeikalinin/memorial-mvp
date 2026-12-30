import { RelativeChooser } from "./RelativeChooser";
import type { KinRelation } from "../utils/kin";
import { DateField } from "./DateField";
import React, { useRef, useState } from "react";
import { Switch, Text, View } from "react-native";
import { ApiError, type MobileApi, type RelativeProfile } from "../api/client";
import { styles as s } from "../theme";
import { personDates } from "../utils/personDates";
import { GenderSelect } from "./GenderSelect";
import { Button, ErrorText, Field, message } from "./UI";

const relations = [
  ["parent", "Родитель"], ["child", "Ребёнок"], ["sibling", "Брат или сестра"],
  ["spouse", "Супруг или супруга"], ["partner", "Партнёр"], ["ex_spouse", "Бывший супруг или супруга"],
  ["step_parent", "Отчим или мачеха"], ["step_child", "Пасынок или падчерица"],
  ["adoptive_parent", "Приёмный родитель"], ["adoptive_child", "Приёмный ребёнок"],
  ["half_sibling", "Брат или сестра по одному родителю"],
] as const;

export function FamilySearch({ api, root, onSelect }: {
  api: MobileApi;
  root: number;
  onSelect: (id: number, name: string) => void;
}) {
  const request = useRef(0);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<RelativeProfile[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const clear = (text: string) => {
    request.current++;
    setQuery(text);
    setResults(undefined);
    setBusy(false);
    setError("");
  };
  async function search() {
    if (!query.trim() || busy) return;
    const generation = ++request.current;
    setError("");
    setBusy(true);
    try {
      const nodes = await api.searchTree(root, query);
      if (request.current === generation) setResults(nodes);
    } catch (reason) {
      if (request.current === generation) setError(message(reason));
    } finally {
      if (request.current === generation) setBusy(false);
    }
  }
  return (
    <View style={s.card}>
      <Field label="Найти в этом дереве" placeholder="Имя, фамилия или год" maxLength={255} value={query} onChangeText={clear}
        returnKeyType="search" onSubmitEditing={() => void search()} />
      <Button secondary label="Найти" busy={busy} disabled={!query.trim()} onPress={() => void search()} />
      <ErrorText error={error} />
      {results?.length === 0 && <Text style={s.text}>Никого не нашли. Попробуйте часть имени.</Text>}
      {results?.map(node => {
        const name = node.name || "Родственник";
        const detail = node.is_card || node.memorial_id < 0 ? "Карточка" : "Страница";
        return <Button key={node.memorial_id}
          label={[name, node.birth_year, detail].filter(Boolean).join(" · ")}
          onPress={() => { clear(""); onSelect(node.memorial_id, name); }} />;
      })}
      {results && <Button secondary label="Сбросить поиск" onPress={() => clear("")} />}
    </View>
  );
}

export function CardForm({ api, node, editing, onSaved, onCancel }: {
  api: MobileApi;
  node: RelativeProfile;
  editing: boolean;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const initial = editing ? node : undefined;
  const [existing, setExisting] = useState<KinRelation>();
  const [relation, setRelation] = useState("");
  const [more, setMore] = useState(false);
  const [name, setName] = useState(initial?.name ?? "");
  const [gender, setGender] = useState(initial?.gender ?? null);
  const [birth, setBirth] = useState(initial?.birth_date?.slice(0, 10) ?? "");
  const [death, setDeath] = useState(initial?.death_date?.slice(0, 10) ?? "");
  const [living, setLiving] = useState(initial?.is_living);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (!name.trim() || busy || living == null || (living && !consent)) return;
    setBusy(true);
    setError("");
    try {
      personDates(birth, living ? "" : death);
      const data = {
        name: name.trim(), gender, is_living: living, consent: living && consent,
        birth_date: birth || null, death_date: living ? null : death || null,
      };
      if (editing) await api.updateFamilyCard(node.memorial_id, data);
      else await api.createFamilyCard(node.memorial_id, { ...data, relationship_type: relation });
      onSaved();
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  if (existing) return <RelativeChooser id={node.memorial_id} relation={existing}
    onCancel={() => setExisting(undefined)} onDone={onSaved}/>;
  return (
    <View style={s.card}>
      {!editing && !relation ? <>
        <Text style={s.h2}>Шаг 1 из 2. Родство</Text>
        <Text style={s.text}>Кем новый родственник приходится этому человеку?{"\n"}{node.name}</Text>
        {relations.slice(0, more ? relations.length : 6).map(([key, label]) => (
          <Button key={key} secondary label={label} onPress={() => setRelation(key)} />
        ))}
        {!more && <Button secondary label="Другие варианты" onPress={() => setMore(true)} />}
      </> : <>
        <Text style={s.h2}>{editing ? "Изменить карточку" : "Шаг 2 из 2. О человеке"}</Text>
        {!editing && <Button secondary disabled={busy}
          label={`${relations.find(([key]) => key === relation)?.[1]} · Изменить родство`}
          onPress={() => setRelation("")} />}
        {!editing && node.memorial_id>0 && ["parent","child","sibling","spouse"].includes(relation) &&
          <Button secondary label="Выбрать существующий мемориал" disabled={busy}
            onPress={()=>setExisting(relation as KinRelation)} />}
        <Field label="Имя и фамилия" value={name} onChangeText={setName} editable={!busy} maxLength={255} />
        <GenderSelect value={gender} onChange={setGender} />
        <DateField label="Дата рождения · необязательно" value={birth}
          onChangeText={setBirth} editable={!busy} />
        <Text style={s.text}>Человек жив?</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {[true, false].map(value => (
            <Button key={String(value)} label={value ? "Да" : "Нет"} secondary={living !== value}
              disabled={busy} onPress={() => { setLiving(value); setConsent(false); }} />
          ))}
        </View>
        {living === true && <View style={s.row}>
          <Text style={[s.text, s.grow]}>У меня есть согласие этого человека на добавление его данных.</Text>
          <Switch accessibilityLabel="Согласие на добавление данных получено"
            value={consent} onValueChange={setConsent} disabled={busy} />
        </View>}
        {living === false && <DateField label="Дата ухода · необязательно" value={death}
          onChangeText={setDeath} editable={!busy} />}
        <ErrorText error={error} />
        <Button label={editing ? "Сохранить изменения" : "Добавить бесплатно"} busy={busy}
          disabled={!name.trim() || living == null || (living && !consent)} onPress={() => void save()} />
      </>}
      <Button secondary label="Отмена" disabled={busy} onPress={onCancel} />
    </View>
  );
}

export function ConvertCard({ api, node, onOpen }: {
  api: MobileApi;
  node: RelativeProfile;
  onOpen: (id: number) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!node.is_card || !node.can_convert || node.is_living !== false) return null;
  if (!confirm) return <Button secondary label="Создать мемориал из карточки" onPress={() => setConfirm(true)} />;
  async function convert() {
    setBusy(true);
    setError("");
    try {
      const result = await api.convertFamilyCard(node.memorial_id);
      onOpen(result.memorial_id);
    } catch (reason) {
      setError(reason instanceof ApiError && reason.status === 402
        ? "На вашем тарифе нет свободного места для мемориала. Карточка сохранена." : message(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={s.card}>
      <Text style={s.text}>Мемориал для «{node.name}» займёт одно место в вашем тарифе. В него можно будет добавить фотографии и воспоминания.</Text>
      <ErrorText error={error} />
      <Button label="Создать мемориал" busy={busy} onPress={() => void convert()} />
      <Button label="Оставить карточку" secondary disabled={busy} onPress={() => { setError(""); setConfirm(false); }} />
    </View>
  );
}
