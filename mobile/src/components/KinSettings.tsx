import {changedPrivacy, modes, visibilityOf, withVisibility, type Visibility} from "../utils/visibility";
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
  ["allow_access", "Разрешить запросы по ссылке", "По ссылке или номеру можно попросить доступ. Решение принимаете вы."],
  ["allow_family", "Принимать запросы на родство", "Связь в дереве не открывает закрытые материалы."],
  ["allow_memories", "Принимать воспоминания", "Предложенные истории появятся после вашей проверки."],
] as const;

export function KinVisibility({api,page,dialog=false,onSaved}: { api: MobileApi; page: KinPerson; dialog?:boolean; onSaved?:(p:Privacy)=>void }) {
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
    if(!draft||!saved||busy)return;
    setBusy(true); setError("");
    try {
      const latest=await api.privacy(page.id);
      const next=changedPrivacy(saved,{...draft,town:draft.town.trim()},latest);
      const row=await api.privacy(page.id,next);
      show(row);
      onSaved?.(row);
      setNotice(true);
    }catch(e){setError(message(e));}
    finally{setBusy(false);}
  }
  if(!saved||!draft)return error ? <>
    <ErrorText error={error}/>
    <Button label="Повторить" onPress={()=>{setError("");retry(v=>v+1);}}/>
  </> : <ActivityIndicator color={colors.primary}/>;
  const mode=visibilityOf(draft);
  const dirty=saved.is_public!==draft.is_public||saved.listed!==draft.listed||fields.some(([key])=>saved[key]!==draft[key])||saved.town!==draft.town.trim();
  return <>
    {!dialog&&<>
    <Choices<Visibility> label="Кто увидит мемориал" disabled={busy||loading} value={mode} options={modes.map(([key,label])=>[key,label])}
       onSelect={v=>change(withVisibility(v==="private"&&draft.is_public?{...draft,allow_access:false}:draft,v))}/>
    <Text style={s.text}>{modes.find(m=>m[0]===mode)?.[2]}</Text>
    <Text style={s.small}>Уже выданные права и отправленные заявки сохранятся. Старый семейный код перестанет действовать.</Text>
    {mode==="public"&&<Field label="Город рождения" maxLength={100} value={draft.town} editable={!busy&&!loading}
        onChangeText={town=>change({...draft,town})}/>}
    </>}
    {fields.map(([key,label,hint])=>{
      if(dialog !== (key==="allow_chat"||key==="allow_family_context"))return null;
      if((key==="allow_signs"||key==="allow_chat"||key==="allow_family_context")&&draft[key]===undefined)return null;
      return <View key={key}>
      <CheckOption label={label} checked={!!draft[key]} disabled={busy||loading||(key==="allow_family_context"&&draft.allow_chat===false)} onChange={v=>change({...draft,[key]:v})}/>
      <Text style={s.small}>{hint}</Text>
    </View>})}
    {!dialog&&!dirty&&<>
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
