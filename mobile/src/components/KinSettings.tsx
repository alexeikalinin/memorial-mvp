import React, { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import type { MobileApi, Memorial } from "../api/client";
import type { KinPerson, Privacy } from "../utils/kin";
import { styles as s, colors } from "../theme";
import { Button, ErrorText, Field, message } from "./UI";
import { MemorialCover } from "./MemorialCover";
import { CheckOption, Choices } from "./KinSearch";

const fields = [
  ["allow_signs","Знаки памяти","Разрешить оставлять цветы и свечи."],
  ["allow_chat","Диалог с мемориалом","Отключение остановит диалог для всех, включая вас."],
  ["allow_family_context","Семейные воспоминания в диалоге","В вашем диалоге можно будет использовать воспоминания с семейных страниц, которыми вы владеете."],
  ["allow_access", "Принимать запросы на просмотр", "Решение по каждому запросу принимаете вы."],
  ["allow_family", "Принимать запросы на родство", "Связь в дереве не открывает закрытые материалы."],
  ["allow_memories", "Принимать воспоминания", "Предложенные истории появятся после вашей проверки."],
] as const;

const modes=[
  ["public","Публичный в поиске","Мемориал можно найти по имени и открыть без приглашения."],
  ["link","По ссылке","Открывается без приглашения по ссылке или QR-коду. В поиске не появится."],
  ["listed","Закрытый в поиске","В поиске доступны ФИО, годы и город. Материалы откроются после одобрения."],
  ["private","Только приглашённые","Страница скрыта из поиска. Доступ выдаёте вы."],
] as const;
type Mode=typeof modes[number][0];
function modeFor(p:Privacy):Mode {return p.is_public?p.listed?"public":"link":p.listed?"listed":"private"}
export function KinVisibility({api,page}: { api: MobileApi; page: KinPerson }) {
  const [preview,setPreview]=useState<Memorial|null>(),[loading,setLoading]=useState(false);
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
    setPreview(undefined);setNotice(false); setError(""); setDraft(value);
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
  const mode=modeFor(draft);
  const dirty=saved.is_public!==draft.is_public||saved.listed!==draft.listed||fields.some(([key])=>saved[key]!==draft[key])||saved.town!==draft.town.trim();
  return <>
    <Text style={s.h2}>{page.name}</Text>
    <Choices<Mode> label="Кто увидит мемориал" disabled={busy||loading} value={mode} options={modes.map(([key,label])=>[key,label])}
       onSelect={v=>change({...draft,is_public:v==="public"||v==="link",listed:v==="public"||v==="listed",
         allow_access:v==="listed",allow_memories:v!=="private"&&draft.allow_memories,allow_family:v!=="private"&&draft.allow_family})}/>
    <Text style={s.text}>{modes.find(m=>m[0]===mode)?.[2]}</Text>
    <Text style={s.small}>Уже выданные права меняются в управлении доступом.</Text>
    {draft.listed&&<Field label="Город рождения" maxLength={100} value={draft.town} editable={!busy&&!loading}
        onChangeText={town=>change({...draft,town})}/>}
    {fields.map(([key,label,hint])=>{
      if(mode==="private"&&["allow_access","allow_family","allow_memories"].includes(key)&&!draft[key])return null;
      if((key==="allow_signs"||key==="allow_chat"||key==="allow_family_context")&&draft[key]===undefined)return null;
      return <View style={s.card} key={key}>
      <CheckOption label={label} checked={!!draft[key]} disabled={busy||loading} onChange={v=>change({...draft,[key]:v})}/>
      <Text style={s.small}>{hint}</Text>
    </View>})}
    {!dirty&&<>
      <Button secondary label={preview!==undefined?"Закрыть предпросмотр":"Посмотреть как посетитель"} busy={loading} onPress={()=>void (async()=>{
        if(preview!==undefined){setPreview(undefined);return}
        if(!saved.is_public){setPreview(null);return}
        setLoading(true);setError("");
        try{
          const visible=await api.guestPage(page.id);
          if(!visible.is_public||visible.current_user_role)throw Error("Не удалось проверить публичную страницу.");
          setPreview(visible);
        }catch(e){setError(message(e))}finally{setLoading(false)}
      })()}/>
      {preview===null?<Text style={s.text}>Страница закрыта. {saved.allow_access?"Можно запросить просмотр после входа.":"Для просмотра нужно приглашение."}</Text>:
       preview&&<View style={s.card}>
         <MemorialCover guest api={api} person={preview}/>
         {!!preview.description&&<Text style={s.text}>{preview.description}</Text>}
         <Text style={s.small}>{[saved.allow_chat&&"Диалог",saved.allow_memories&&"Предложить воспоминание",saved.allow_signs&&"Знаки памяти"].filter(Boolean).join(" · ")}</Text>
       </View>}
    </>}
    <ErrorText error={error}/>
    {dirty && <>
      <Button label="Сохранить настройки" busy={busy} onPress={()=>void save()}/>
      <Button label="Отменить изменения" secondary disabled={busy} onPress={()=>change(saved)}/>
    </>}
    {notice && <Text accessibilityLiveRegion="polite" style={[s.text,{color:colors.green}]}>Настройки сохранены</Text>}
  </>;
}
