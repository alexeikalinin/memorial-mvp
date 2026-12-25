import {router,useFocusEffect} from "expo-router";
import React,{useState,useCallback} from "react";
import {ActivityIndicator,Text,View} from "react-native";
import {useSession} from "../auth/session";
import type {HubEvent} from "../api/client";
import {Button,Screen,message,ErrorText} from "../components/UI";
import {CheckOption,Choices} from "../components/KinSearch";
import {styles as s,colors} from "../theme";

const actions={review:"Рассмотреть",requests:"К обращениям",signs:"Знаки памяти",voice:"К голосу",open:"Открыть страницу",none:""};
export default function Notifications(){
 const {api,user}=useSession();
 const [items,setItems]=useState<HubEvent[]>([]), [filter,setFilter]=useState<number|null>(null),
   [decision,setDecision]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),
   [refresh,reload]=useState(0),[choose,setChoose]=useState(false);
 useFocusEffect(useCallback(()=>{
   if(!user)return;
   let active=true;setBusy(true);if(refresh)setError("");
   void api.notifications().then(({items})=>{if(active)setItems(items)})
      .catch(e=>{if(active)setError(message(e))}).finally(()=>{if(active)setBusy(false)});
   return ()=>{active=false};
 },[api,user,refresh]));
 if(!user)return null;
 const pages=new Map<number,string>();
 for(const item of items)if(item.mid)pages.set(item.mid,item.name);
 const visible=items.filter(it=>(!filter||filter===it.mid)&&(!decision||it.action==="review"));
 const unread=visible.filter(it=>!it.read).map(it=>it.id);
 async function mark(ids:string[]){
   setBusy(true);setError("");
   try{for(let i=0;i<ids.length;i+=500)await api.markRead(ids.slice(i,i+500));setItems(rows=>rows.map(it=>ids.includes(it.id)?{...it,read:true}:it))}
   catch(e){setError(message(e))}finally{setBusy(false)}
 }
 async function open(it:HubEvent){
   if(!it.read)await mark([it.id]);
   if(it.action==="requests")router.push("/kin?tab=outbox");
   else if(it.action==="review"&&it.kind!=="memory")router.push(`/kin?tab=inbox&ref=${it.ref||""}&kind=${it.kind}`);
   else if(it.mid)router.push(`/m/${it.mid}?tab=${it.action}&ref=${it.ref||""}`);
 }
 return <Screen title="Уведомления" onBack={()=>router.back()} onRefresh={()=>reload(v=>v+1)} refreshing={busy}>
   <Button secondary label={(filter?pages.get(filter)||"Мемориал":"Все мемориалы")+" ▾"} onPress={()=>setChoose(!choose)}/>
   {choose&&<Choices<number|null> label="Мемориал" value={filter} options={[[null,"Все"],...pages.entries()]} onSelect={v=>{setFilter(v);setChoose(false)}}/>}
   <CheckOption checked={decision} label="Требуют решения" disabled={busy} onChange={setDecision}/>
   <Button secondary label="Настроить уведомления" onPress={()=>router.push("/dates")}/>
   <ErrorText error={error}/>
   {!!error&&<Button label="Повторить" onPress={()=>reload(v=>v+1)}/>}
   {busy?<ActivityIndicator color={colors.primary}/>:!error&&!visible.length?<Text style={s.subtitle}>Нет уведомлений по выбранным условиям.</Text>:null}
   {!!unread.length&&<Button label="Отметить показанные как прочитанные" secondary disabled={busy} onPress={()=>void mark(unread)}/>}
   {visible.map(it=><View key={it.id} style={[s.card,!it.read&&{borderColor:colors.primary}]}>
     <Text style={s.small}>{!it.read?"● Новое · ":""}{new Date(it.created_at).toLocaleDateString("ru-RU")}</Text>
     {!!it.name&&<Text style={s.h2}>{it.name}</Text>}
     <Text style={s.text}>{it.text}</Text>
     {!!actions[it.action]&&(it.mid||it.action==="requests")?<Button secondary disabled={busy} label={actions[it.action]} onPress={()=>void open(it)}/>:
      !it.read&&<Button secondary disabled={busy} label="Прочитано" onPress={()=>void mark([it.id])}/>}
   </View>)}
 </Screen>
}
