import React, { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import type { MobileApi } from "../api/client";
import type { KinPerson, Privacy } from "../utils/kin";
import { styles as s, colors } from "../theme";
import { Button, ErrorText, Field, message } from "./UI";
import { CheckOption } from "./KinSearch";

const fields = [
  ["is_public", "Открыть страницу всем", "Любой человек по ссылке или QR-коду увидит публичные материалы."],
  ["listed", "Показывать в поиске", "После входа будут видны имя, прежняя фамилия, годы жизни и город. Нужна дата ухода."],
  ["allow_access", "Принимать запросы на просмотр", "Решение по каждому запросу принимаете вы."],
  ["allow_family", "Принимать запросы на родство", "Связь в дереве не открывает закрытые материалы."],
  ["allow_memories", "Принимать воспоминания", "Предложенные истории появятся после вашей проверки."],
] as const;

export function KinVisibility({api,page}: { api: MobileApi; page: KinPerson }) {
  const [saved,setSaved] = useState<Privacy>();
  const [draft,setDraft] = useState<Privacy>();
  const [error,setError] = useState(""), [busy,setBusy] = useState(false),
    [notice,setNotice] = useState(false), [revision,retry] = useState(0);
  function show(row:Privacy) {
    setSaved({...row,town:row.town||""});
    setDraft({...row,town:row.town||""});
  }
  useEffect(()=>{
    let active=true;
    void api.privacy(page.id).then(row=>{if(active)show(row);})
      .catch(e=>{ if(active)setError(message(e)); });
    return ()=>{active=false;};
  },[page.id,api,revision]);
  function change(value: Privacy) {
    setNotice(false); setError(""); setDraft(value);
  }
  async function save() {
    if(!draft||busy)return;
    setBusy(true); setError("");
    try {
      show(await api.privacy(page.id,{...draft,town:draft.town.trim()}));
      setNotice(true);
    }catch(e){setError(message(e));}
    finally{setBusy(false);}
  }
  if(!saved||!draft)return error ? <>
    <ErrorText error={error}/>
    <Button label="Повторить" onPress={()=>{setError("");retry(v=>v+1);}}/>
  </> : <ActivityIndicator color={colors.primary}/>;
  const dirty=fields.some(([key])=>saved[key]!==draft[key])||saved.town!==draft.town.trim();
  return <>
    <Text style={s.h2}>{page.name}</Text>
    <Text style={s.subtitle}>Просмотр, поиск и обращения настраиваются отдельно. Уже выданные права меняются в управлении доступом.</Text>
    {fields.map(([key,label,hint])=><View style={s.card} key={key}>
      <CheckOption label={label} checked={draft[key]} disabled={busy} onChange={v=>change({...draft,[key]:v})}/>
      <Text style={s.small}>{hint}</Text>
      {key==="listed"&&<Field label="Город рождения" maxLength={100} value={draft.town} editable={!busy}
        onChangeText={town=>change({...draft,town})}/>}
    </View>)}
    <ErrorText error={error}/>
    {dirty && <>
      <Button label="Сохранить настройки" busy={busy} onPress={()=>void save()}/>
      <Button label="Отменить изменения" secondary disabled={busy} onPress={()=>change(saved)}/>
    </>}
    {notice && <Text accessibilityLiveRegion="polite" style={[s.text,{color:colors.green}]}>Настройки сохранены</Text>}
  </>;
}
