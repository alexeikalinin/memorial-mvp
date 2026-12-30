import { Favorite } from "./Hub";
import React, { useCallback, useRef, useState } from "react";
import { useScreenRefresh } from "../utils/useScreenRefresh";
import { directoryPath } from "../navigation/links";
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
      {!!label && <Text style={s.text}>{label}</Text>}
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
    [null, "Не предоставлять"],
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
  intent="access",
  initialRelation,
  done,
  back,
}: {
  api: MobileApi;
  target: KinResult;
  pages: KinPerson[];
  source?: KinPerson;
  code?: string;
  initialRelation?: KinRelation;
  intent?: "family"|"access"|"memory";
  done: (text: string) => void;
  back: () => void;
}) {
  const family = intent==="family" && (target.owned || target.allow_family !== false);
  const access = !target.owned && target.allow_access !== false;
  const [from, setFrom] = useState<number | null>(family ? source?.id ?? null : null);
  const [relationship, setRelationship] = useState<KinRelation | null>(initialRelation ?? null);
  const [role, setRole] = useState<KinRole>(access && !family ? "viewer" : null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const page = pages.find((row) => row.id === from && row.id !== target.id);
  const available = pages.filter((row) => family && row.id !== target.id);
  const [choosePage, setChoosePage] = useState(family && !source);
  const writing=intent==="memory";
  const [memory, setMemory] = useState("");
  const canSend = page ? !!relationship && (target.owned || !!note.trim()) : !target.owned && !!role;
  async function submitMemory() {
    if (busy || !memory.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api.kinMemory(target.id, memory);
      setMemory("");
      done("Воспоминание отправлено на проверку семье.");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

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
        done("Заявка отправлена. Ответ появится в «Уведомлениях».");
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
      {writing ? (
        <>
          <Text style={s.small}>Семья проверит текст перед публикацией. Запрашивать доступ к странице не нужно.</Text>
          <Field label="Ваше воспоминание" value={memory} onChangeText={setMemory}
            maxLength={5000} multiline editable={!busy} />
          <Button label="Отправить на проверку" busy={busy} disabled={!memory.trim()}
            onPress={() => void submitMemory()} />
        </>
      ) : <>
      {family && !available.length && (
        <Text style={s.text}>
          Для связи нужна ваша страница. Создайте её, затем вернитесь к заявке.
        </Text>
      )}
      {family && !!available.length && !choosePage && (
        <Button secondary label={page ? "Связать с другой страницей · " + page.name : "Запросить родство"}
          disabled={busy} onPress={() => setChoosePage(true)} />
      )}
      {!!available.length && choosePage && (
        <Choices<number | null>
          label="С какой страницей связать?"
          value={from}
          disabled={busy}
          options={[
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
      {!!page && (
        <Choices<KinRelation | null>
          label={target.name + " — кто для " + page.name + "?"}
          value={relationship}
          options={Object.entries(relationships) as [KinRelation, string][]}
          disabled={busy}
          onSelect={setRelationship}
        />
      )}
      {!target.owned && !family && !access && (
        <Text style={s.small}>Семья не принимает запросы на просмотр.</Text>
      )}
      {!target.owned && (page || (!family && access)) && (
        <>
          {page && !access ? <Text style={s.text}>Только подтверждение родства</Text> : page ? <CheckOption label="Также запросить просмотр" checked={role==="viewer"} onChange={v=>setRole(v?"viewer":null)} disabled={busy}/>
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
      {((!family && access) || !!page) && (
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
  accessible,
  query: q, onQuery, remote = true, initialRelation, onLinked,
}: {
  api: MobileApi;
  pages: KinPerson[];
  source?: KinPerson;
  accessible:Set<number>;
  query: string;
  onQuery: (value:string)=>void;
  remote?: boolean;
  onLinked?: (notice:string)=>void;
  initialRelation?: KinRelation;
}) {
  const [birth, setBirth] = useState(""),
    [death, setDeath] = useState(""),
    [birthApprox, setBirthApprox] = useState(false),
    [deathApprox, setDeathApprox] = useState(false),
    [town, setTown] = useState("");
  const [results, setResults] = useState<KinResult[]>(),
    [target, setTarget] = useState<KinResult>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [intent,setIntent]=useState<"family"|"access"|"memory">("access");
  const [filters,setFilters]=useState(false);
  const code=kinCode(q);
  const path=directoryPath(q);
  const generation=useRef(0);
  const [submitted,setSubmitted]=useState(false);
  const [revision,retry]=useState(0);
  const sourceId=source?.id;
  useScreenRefresh(useCallback(()=>{
    if(!remote){setBusy(false);return;}
    if(!submitted || target || !revision) return;
    const request=++generation.current;
    const matches=code ? api.kinResolve(code) : api.kinSearch(q, {
      town, birth_year:birth, death_year:death, birth_approx:birthApprox, death_approx:deathApprox,
      public_only:!sourceId,
    });
    void matches.then(rows=>{
      if(request!==generation.current)return;
      setResults(rows.filter(row=>row.id!==sourceId && (code || sourceId || row.is_public)));
      setError("");
    }).catch(e=>{
      if(request===generation.current){setResults(undefined);setError(message(e));}
    }).finally(()=>{if(request===generation.current)setBusy(false)});
  },[api,sourceId,code,q,remote,submitted,target,birth,death,town,birthApprox,deathApprox,revision]),
  useCallback(()=>{generation.current++;},[]));
  const byCode=!!(code||path);
  function select(row:KinResult, action:typeof intent){
    setTarget({...row,allow_access:!accessible.has(row.id)&&!row.is_public&&row.allow_access!==false});
    setIntent(action);
  }
  async function search() {
    if (busy || (!remote && !byCode)) return;
    setResults(undefined);
    setError("");
    setNotice("");

    if(path){
      if(!source){router.push(path as `/m/${number}`);return;}
      const id=Number(path.slice(3));
      if(id===source.id){setError("Укажите другой мемориал.");return;}
      setBusy(true);
      try {
        const [page,opts] = await Promise.all([api.getMemorial(id),api.pageOptions(id)]);
        setResults([{...opts, id, name:page.name, owned:pages.some(p=>p.id===id), is_public:page.is_public,
          birth_year:page.birth_year_only??null, death_year:page.death_year_only??null,
          maiden_name:page.maiden_name??null, town:page.birth_city??null}]);
      } catch {setError("Эта страница недоступна. Попросите у семьи код или приглашение.");}
      finally {setBusy(false);}
      return;
    }
    if (byCode && !code) {
      setError("Вставьте код VSP целиком или ссылку от семьи.");
      return;
    }
    if (!byCode && (q.trim().length < 2 || /^https?:|^vsp-/i.test(q.trim()))) {
      setError(
        "Укажите имя, номер, ссылку или код VSP целиком.",
      );
      return;
    }
    if (!byCode && [birth, death].some(year => year && !/^\d{4}$/.test(year))) {
      setError("Укажите год четырьмя цифрами.");
      return;
    }
    if (!byCode && ((birthApprox && !birth) || (deathApprox && !death))) {
      setError("Введите примерный год или снимите отметку «Не помню точно».");
      return;
    }
    setSubmitted(true);
    setBusy(true);
    retry(v=>v+1);
  }
  function edit<T,>(update: (text: T) => void) {
    return (text: T) => {
      generation.current++;
      setSubmitted(false);
      setBusy(false);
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
        intent={intent}
        initialRelation={initialRelation}
        code={code ?? undefined}
        back={() => setTarget(undefined)}
        done={(text) => {
          if(intent==="family"&&onLinked)onLinked(text);
          else setNotice(text);
          setTarget(undefined);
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
        label="Имя, фамилия, год, ссылка или код"
        placeholder={
          "Фамилия, в том числе прежняя"
        }
        maxLength={255}
        autoCorrect={false}
        value={q}
        onChangeText={edit(onQuery)}
        clearButtonMode="while-editing"
        returnKeyType="search"
        onSubmitEditing={() => void search()}
      />
      {(remote||byCode)&&<>
      {!byCode&&<Button secondary label={filters?"Скрыть фильтры":"Уточнить годы и город"} onPress={()=>setFilters(!filters)}/>}
      {!byCode && filters && (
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
        label={byCode ? (path?"Открыть мемориал":"Найти по коду") : "Найти"}
        disabled={!q.trim()}
        busy={busy}
        onPress={() => void search()}
      />
      </>}
      <ErrorText error={error} />
      {remote && results?.length === 0 && (
        <Text style={s.text}>
          Совпадений нет. Уточните данные или попросите у семьи ссылку. В дереве
          можно создать личную карточку.
        </Text>
      )}
      {(remote||byCode) && results?.map((row) => (
        <View key={row.id} style={s.card}>
          <Text style={s.h2}>{row.name}</Text>
          {!!kinDetails(row) && (
            <Text style={s.subtitle}>{kinDetails(row)}</Text>
          )}
          {(row.owned||row.is_public||accessible.has(row.id))?
            <Button label="Открыть мемориал" onPress={()=>router.push(`/m/${row.id}`)}/>:
            row.allow_access!==false?<Button label="Запросить просмотр" onPress={()=>select(row,"access")}/>:
            <Text style={s.small}>Семья не принимает запросы на просмотр.</Text>}
          {!row.owned&&row.allow_memories!==false&&!code&&<Button secondary label="Предложить воспоминание" onPress={()=>select(row,"memory")}/>}
          {(row.owned||row.allow_family!==false)&&<Button secondary label="Добавить в семейное дерево" onPress={()=>select(row,"family")}/>}
          {(row.owned||row.is_public||accessible.has(row.id))&&<Favorite id={row.id}/>}
        </View>
      ))}
    </>
  );
}
