import React, { useEffect, useState } from "react";
import { memorialPath } from "../navigation/links";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import type { MobileApi } from "../api/client";
import {
  kinCode,
  kinDetails,
  relationships,
  roles,
  type KinPerson,
  type KinRelation,
  type KinResult,
  type KinRole,
} from "../utils/kin";
import { styles as s, colors } from "../theme";
import { Button, ErrorText, Field, message } from "./UI";

export function Choices<T extends string | number | null>({
  label,
  options,
  value,
  onSelect,
  disabled,
}: {
  label: string;
  options: [T, string][];
  value: T;
  onSelect: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.text}>{label}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {options.map(([id, text]) => (
          <View key={String(id)} style={{ maxWidth: "100%" }}>
            <Button
              label={value === id ? "✓ " + text : text}
              secondary={value !== id}
              disabled={disabled}
              onPress={() => onSelect(id)}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

export function RolePicker({
  value,
  onSelect,
  editor,
  disabled,
}: {
  value: KinRole;
  onSelect: (v: KinRole) => void;
  editor: boolean;
  disabled: boolean;
}) {
  const options: [KinRole, string][] = [
    [null, "Без доступа"],
    ["viewer", roles.viewer],
  ];
  if (editor) options.push(["editor", roles.editor]);
  return (
    <Choices
      label="Доступ к странице"
      value={value}
      options={options}
      onSelect={onSelect}
      disabled={disabled}
    />
  );
}

export function CheckOption({ label, checked, disabled, onChange }: {
  label: string; checked: boolean; disabled: boolean; onChange: (value: boolean) => void;
}) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={label}
      accessibilityState={{checked, disabled}} disabled={disabled}
      onPress={() => onChange(!checked)} style={[s.row, {minHeight: 48}]}>
      <View style={{width: 26, height: 26, alignItems: "center", justifyContent: "center",
        backgroundColor: checked ? colors.primary : colors.surface,
        borderColor: colors.primary, borderWidth: 1, borderRadius: 6}}>
        {checked && <Text style={{color: colors.bg, fontWeight: "700"}}>✓</Text>}
      </View>
      <Text style={[s.text, s.grow]}>{label}</Text>
    </Pressable>
  );
}

function YearFilter({ label, year, approx, disabled, setYear, setApprox }: {
  label: string; year: string; approx: boolean; disabled: boolean;
  setYear: (v: string) => void; setApprox: (v: boolean) => void;
}) {
  return (
    <View>
      <Field label={label + " · необязательно"} inputMode="numeric" maxLength={4}
        value={year} editable={!disabled} onChangeText={setYear}
        placeholder={approx ? "Примерный год" : "ГГГГ"} />
      <CheckOption label={"Не помню точно " + label.toLowerCase()} checked={approx}
        disabled={disabled} onChange={setApprox} />
      {approx && <Text style={s.small}>{/^\d{4}$/.test(year)
        ? `Ищем с ${Number(year) - 5} по ${Number(year) + 5} год`
        : "Введите примерный год. Учтём пять лет до и после него."}</Text>}
    </View>
  );
}

export function Proposal({
  api,
  target,
  pages,
  source,
  code,
  done,
  back,
}: {
  api: MobileApi;
  target: KinResult;
  pages: KinPerson[];
  source?: KinPerson;
  code?: string;
  done: (text: string) => void;
  back: () => void;
}) {
  const family = target.owned || target.allow_family !== false;
  const access = !target.owned && target.allow_access !== false;
  const [from, setFrom] = useState<number | null>(family ? source?.id ?? null : null);
  const [relationship, setRelationship] = useState<KinRelation | null>(null);
  const [role, setRole] = useState<KinRole>(access && !(source && family) ? "viewer" : null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const page = pages.find((row) => row.id === from && row.id !== target.id);
  const available = pages.filter((row) => family && row.id !== target.id);
  const [choosePage, setChoosePage] = useState(target.owned && !source);
  const [writing, setWriting] = useState(false);
  const [memory, setMemory] = useState("");
  const canSend = page ? !!relationship && (target.owned || !!note.trim()) : !target.owned && !!role;
  async function submitMemory() {
    if (busy || !memory.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api.kinMemory(target.id, memory);
      setMemory("");
      setWriting(false);
      setMemorySent(true);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const [memorySent, setMemorySent] = useState(false);
  async function send() {
    if (!canSend || busy) return;
    setError("");
    setBusy(true);
    try {
      if (target.owned && page && relationship) {
        await api.kinConnect(page.id, target.id, relationship);
        done("Связь сохранена. Вернитесь в семейное дерево.");
      } else {
        await api.kinPropose({
          source_id: page?.id ?? null,
          target_id: target.id,
          relationship_type: page ? relationship : null,
          role,
          message: note.trim(),
          ...(code ? { code } : {}),
        });
        done("Заявка отправлена. Ответ появится в исходящих.");
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={s.card}>
      <Text style={s.h2}>{target.name}</Text>
      {!!kinDetails(target) && (
        <Text style={s.subtitle}>{kinDetails(target)}</Text>
      )}
      {(target.is_public || target.owned) && (
        <Button
          secondary
          label="Открыть мемориал"
          disabled={busy}
          onPress={() => router.push(`/m/${target.id}`)}
        />
      )}
      {!target.owned && target.allow_memories !== false && !code && !memorySent && (
        <Button secondary label={writing ? "Вернуться к заявке" : "Предложить воспоминание"}
          disabled={busy} onPress={() => {setWriting(!writing); setError("");}} />
      )}
      {memorySent && <Text accessibilityLiveRegion="polite" style={s.text}>Воспоминание отправлено на проверку семье.</Text>}
      {writing ? (
        <>
          <Text style={s.small}>Семья проверит текст перед публикацией. Запрашивать доступ к странице не нужно.</Text>
          <Field label="Ваше воспоминание" value={memory} onChangeText={setMemory}
            maxLength={5000} multiline editable={!busy} />
          <Button label="Отправить на проверку" busy={busy} disabled={!memory.trim()}
            onPress={() => void submitMemory()} />
        </>
      ) : <>
      {target.owned && !available.length && (
        <Text style={s.text}>
          Это ваша страница. Для связи нужны две страницы.
        </Text>
      )}
      {!!available.length && !choosePage && (
        <Button secondary label={page ? "Связать с другой страницей · " + page.name : "Запросить родство"}
          disabled={busy} onPress={() => setChoosePage(true)} />
      )}
      {!!available.length && choosePage && (
        <Choices<number | null>
          label="С какой страницей связать?"
          value={from}
          disabled={busy}
          options={[
            ...(!access
              ? []
              : [[null, "Только запрос доступа"] as [null, string]]),
            ...available.map((row) => [row.id, row.name] as [number, string]),
          ]}
          onSelect={(id) => {
            setFrom(id);
            setChoosePage(false);
            setRelationship(null);
            setRole(id ? null : "viewer");
          }}
        />
      )}
      {!!page && access && !choosePage && (
        <Button secondary label="Только запрос доступа" disabled={busy} onPress={() => {setFrom(null); setRole("viewer"); setRelationship(null);}} />
      )}
      {!!page && (
        <Choices<KinRelation | null>
          label={target.name + " — кто для " + page.name + "?"}
          value={relationship}
          options={Object.entries(relationships) as [KinRelation, string][]}
          disabled={busy}
          onSelect={setRelationship}
        />
      )}
      {!target.owned && !page && !access && (
        <Text style={s.small}>Семья не принимает запросы на просмотр.</Text>
      )}
      {!target.owned && (page || access) && (
        <>
          {page && !access ? <Text style={s.text}>Только подтверждение родства</Text> : page ? <RolePicker value={role} onSelect={setRole} editor={false} disabled={busy} />
            : <Text style={s.text}>Запрос на просмотр материалов</Text>}
          <Text style={s.small}>
            Владелец увидит ваше имя и сообщение.
            {page ? " Он также увидит название выбранной страницы. Когда семья подтвердит родство, в обоих деревьях появится связь. Доступ к материалам выдаётся отдельно." : ""}
          </Text>
          <Field
            label={page ? "Сообщение семье · обязательно" : "Пояснение семье · необязательно"}
            placeholder={page ? "Расскажите, как связаны ваши семьи" : "Откуда вы знали человека?"}
            value={note}
            onChangeText={setNote}
            editable={!busy}
            maxLength={500}
            multiline
          />
        </>
      )}
      {(access || !!page) && (
        <Button
          label={target.owned ? "Связать страницы" : "Отправить заявку"}
          busy={busy}
          disabled={!canSend}
          onPress={() => void send()}
        />
      )}
      </>}
      <ErrorText error={error} />
      <Button
        label="Назад к результатам"
        secondary
        disabled={busy}
        onPress={back}
      />
    </View>
  );
}

export function KinSearch({
  api,
  pages,
  source,
  byCode = false,
}: {
  api: MobileApi;
  pages: KinPerson[];
  source?: KinPerson;
  byCode?: boolean;
}) {
  const [q, setQ] = useState(""),
    [birth, setBirth] = useState(""),
    [death, setDeath] = useState(""),
    [birthApprox, setBirthApprox] = useState(false),
    [deathApprox, setDeathApprox] = useState(false),
    [town, setTown] = useState("");
  const [results, setResults] = useState<KinResult[]>(),
    [target, setTarget] = useState<KinResult>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const code = byCode ? kinCode(q) : null;
  async function search() {
    if (busy) return;
    setResults(undefined);
    setError("");
    setNotice("");
    const path=memorialPath(q.trim());
    if(path){router.push(path as `/m/${number}`);return;}
    if (byCode && !code) {
      setError("Вставьте код VSP целиком или ссылку от семьи.");
      return;
    }
    if (!byCode && (q.trim().length < 2 || /^https?:|^vsp-/i.test(q.trim()))) {
      setError(
        "Введите хотя бы две буквы имени. Для ссылки и кода выберите вкладку «Ввести код».",
      );
      return;
    }
    if ([birth, death].some(year => year && !/^\d{4}$/.test(year))) {
      setError("Укажите год четырьмя цифрами.");
      return;
    }
    if ((birthApprox && !birth) || (deathApprox && !death)) {
      setError("Введите примерный год или снимите отметку «Не помню точно».");
      return;
    }
    setBusy(true);
    try {
      const matches = code
        ? await api.kinResolve(code)
        : await api.kinSearch(q, {town, birth_year: birth, death_year: death,
            birth_approx: birthApprox, death_approx: deathApprox});
      setResults(matches.filter((row) => row.id !== source?.id));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  function edit<T,>(update: (text: T) => void) {
    return (text: T) => {
      setResults(undefined);
      setError("");
      setNotice("");
      update(text);
    };
  }
  if (target)
    return (
      <Proposal
        api={api}
        pages={pages}
        source={source}
        target={target}
        code={code ?? undefined}
        back={() => setTarget(undefined)}
        done={(text) => {
          setNotice(text);
          setTarget(undefined);
          setQ("");
          setResults(undefined);
        }}
      />
    );
  return (
    <>
      {!!notice && (
        <Text
          accessibilityLiveRegion="polite"
          style={[s.text, { color: colors.green }]}
        >
          {notice}
        </Text>
      )}
      <Field
        label={byCode ? "Код или ссылка" : "Имя или фамилия"}
        placeholder={
          byCode ? "VSP-XXXX-XXXX-XXXX-XXXX" : "Можно указать прежнюю фамилию"
        }
        maxLength={255}
        autoCorrect={false}
        value={q}
        onChangeText={edit(setQ)}
        editable={!busy}
        returnKeyType="search"
        onSubmitEditing={() => void search()}
      />
      {!byCode && (
        <>
          <YearFilter label="Год рождения" year={birth} approx={birthApprox}
            setYear={edit<string>(setBirth)} setApprox={edit<boolean>(setBirthApprox)} disabled={busy} />
          <YearFilter label="Год ухода" year={death} approx={deathApprox}
            setYear={edit<string>(setDeath)} setApprox={edit<boolean>(setDeathApprox)} disabled={busy} />
          <Field
            label="Город рождения · необязательно"
            maxLength={100}
            value={town}
            onChangeText={edit(setTown)}
            editable={!busy}
          />
        </>
      )}
      <Button
        label={byCode ? (memorialPath(q.trim())?"Открыть мемориал":"Найти по коду") : "Найти мемориал"}
        disabled={!q.trim()}
        busy={busy}
        onPress={() => void search()}
      />
      <ErrorText error={error} />
      {results?.length === 0 && (
        <Text style={s.text}>
          Совпадений нет. Уточните данные или попросите у семьи код. В дереве
          можно создать личную карточку.
        </Text>
      )}
      {results?.map((row) => (
        <View key={row.id} style={s.card}>
          <Text style={s.h2}>{row.name}</Text>
          {!!kinDetails(row) && (
            <Text style={s.subtitle}>{kinDetails(row)}</Text>
          )}
          <Button
            secondary
            label={row.owned ? "Моя страница" : "Выбрать мемориал"}
            onPress={() => setTarget(row)}
          />
        </View>
      ))}
    </>
  );
}

export function SimilarPages({ api, name }: { api: MobileApi; name: string }) {
  const [chosen, setChosen] = useState<KinResult>();
  const [sent, setSent] = useState<KinResult>();
  const [response, setMatches] = useState<{
    query: string;
    rows: KinResult[];
  }>();
  const query = name.trim();
  useEffect(() => {
    let active = true;

    if (query.length < 3 || query.length > 255 || /^https?:|^vsp-/i.test(query))
      return;
    const timer = setTimeout(
      () =>
        void api
          .kinSearch(query)
          .then((rows) => {
            if (active) setMatches({ query, rows: rows.slice(0, 3) });
          })
          .catch(() => {}),
      650,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, query]);
  if (response?.query !== query || !response.rows.length) return null;
  const matches = response.rows;
  if (chosen && matches.includes(chosen))
    return (
      <Proposal
        api={api}
        target={chosen}
        pages={[]}
        done={() => {
          setSent(chosen);
          setChosen(undefined);
        }}
        back={() => setChosen(undefined)}
      />
    );
  if (sent && matches.includes(sent))
    return (
      <View style={s.card}>
        <Text style={s.text}>
          Заявка отправлена. Дождитесь ответа семьи, чтобы не создавать вторую
          страницу.
        </Text>
        <Button
          label="Перейти к заявкам"
          onPress={() => router.push("/kin?tab=outbox")}
        />
      </View>
    );
  return (
    <View style={s.card}>
      <Text style={s.text}>
        Похожие страницы уже есть. Проверьте совпадения перед созданием.
      </Text>
      {matches.map((row) => (
        <Button
          secondary
          key={row.id}
          label={[row.name, kinDetails(row)].filter(Boolean).join(" · ")}
          onPress={() =>
            row.owned ? router.push(`/m/${row.id}`) : setChosen(row)
          }
        />
      ))}
    </View>
  );
}
