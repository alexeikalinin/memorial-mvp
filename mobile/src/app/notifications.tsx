import React, { useCallback, useRef, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, Text, View } from "react-native";
import { useSession } from "../auth/session";
import { AuthScreen } from "../screens/AuthScreen";
import type { HubEvent } from "../api/client";
import { Button, Screen, message, ErrorText } from "../components/UI";
import { Choices } from "../components/KinSearch";
import { KinRequestCard } from "../components/KinRequests";
import { CenterCard } from "../components/CenterCard";
import type { KinRequest, CenterItem } from "../utils/kin";
import { useScreenRefresh } from "../utils/useScreenRefresh";
import { target } from "../push/target";
import { styles as s, colors } from "../theme";

const actions={review:"Рассмотреть",requests:"К отправленным",signs:"Знаки памяти",voice:"К голосу",open:"Открыть страницу",none:""};
type Tab = "feed" | "inbox" | "outbox";
export default function Notifications() {
  const {user,ready,api,authenticated}=useSession();
  if (!ready) return null;
  if (!user) return <AuthScreen api={api} onAuthenticated={authenticated}/>;
  return <Inbox key={user.id}/>;
}

function Inbox() {
  const {api,user}=useSession();
  const params=useLocalSearchParams<{source?:string;tab?:string;kind?:string;ref?:string}>();
  const [tab,setTab]=useState<Tab>(params.tab==="outbox"?"outbox":params.tab==="inbox"?"inbox":"feed");
  const [filter,setFilter]=useState<number|null>(Number(params.source)||null);
  const [focus,setFocus]=useState<{id:number;kind:string}|null>(params.ref&&params.kind?{id:Number(params.ref),kind:params.kind}:null);
  const [items,setItems]=useState<HubEvent[]>([]);
  const [center,setCenter]=useState<CenterItem[]>([]);
  const [requests,setRequests]=useState<KinRequest[]>([]);
  const [accessible,setAccessible]=useState(new Set<number>());
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[choose,setChoose]=useState(false);
  const request=useRef(0);
  const load=useCallback(async (silent=false)=>{
    if(!user)return;
    const run=++request.current;
    if(!silent)setBusy(true);
    const [feed,all,kin,pages]=await Promise.allSettled([api.notifications(),api.center(),api.kinRequests(),api.listMemorials(user)]);
    if(run!==request.current)return;
    setItems(feed.status==="fulfilled"?feed.value.items:[]);
    setCenter(all.status==="fulfilled"?all.value.filter(row=>row.kind!=="kin"):[]);
    setRequests(kin.status==="fulfilled"?kin.value:[]);
    setAccessible(new Set(pages.status==="fulfilled"?pages.value.map(p=>p.id):[]));
    const failed=[feed,all,kin,pages].find(result=>result.status==="rejected");
    setError(failed?.status==="rejected"?message(failed.reason):"");
    setBusy(false);
  },[api,user]);
  useScreenRefresh(load,useCallback(()=>{request.current++},[]));
  const reload=()=>void load();
  const pages=new Map<number,string>();
  for(const item of items)if(item.mid)pages.set(item.mid,item.name);
  for(const item of center)pages.set(item.mid,item.title);
  for(const item of requests){
    pages.set(item.target.id,item.target.name);
    if(item.source)pages.set(item.source.id,item.source.name);
  }
  const visible=items.filter(it=>!filter||filter===it.mid);
  const unread=visible.filter(it=>!it.read).map(it=>it.id);
  const pending=new Set(requests.filter(r=>!r.incoming&&r.status==="pending"&&r.role).map(r=>r.target.id));
  const incoming=tab==="inbox";
  const fresh=center.filter(r=>r.incoming===incoming&&(!filter||r.mid===filter)&&(!focus||(focus.kind===r.kind&&focus.id===r.id)));
  const list=requests.filter(r=>r.incoming===incoming&&(!filter||r.target.id===filter||r.source?.id===filter)&&(!focus||(focus.kind==="kin"&&focus.id===r.id)))
    .sort((a,b)=>Number(b.status==="pending")-Number(a.status==="pending"));
  async function mark(ids:string[]){
    setBusy(true);setError("");request.current++;
    try {
      for(let i=0;i<ids.length;i+=500) await api.markRead(ids.slice(i,i+500));
      setItems(rows=>rows.map(it=>ids.includes(it.id)?{...it,read:true}:it));
    } catch(e){setError(message(e))} finally{setBusy(false)}
  }
  async function open(it:HubEvent){
    if(!it.read)await mark([it.id]);
    if(it.action==="requests"||it.action==="review"&&it.kind!=="memory"){
      setFocus(it.action==="review"&&it.ref?{kind:it.kind,id:it.ref}:null);
      setTab(it.action==="requests"?"outbox":"inbox");reload();return;
    }
    router.push(target(it));
  }
  function card(it:HubEvent) {
    return <View key={it.id} style={[s.card,!it.read&&{borderColor:colors.primary}]}>
      <Text style={s.small}>{!it.read?"● Новое · ":""}{new Date(it.created_at).toLocaleDateString("ru-RU")}</Text>
      {!!it.name&&<Text style={s.h2}>{it.name}</Text>}
      <Text style={s.text}>{it.text}</Text>
      {!!actions[it.action]&&(it.mid||it.action==="requests")?<Button secondary disabled={busy} label={actions[it.action]} onPress={()=>void open(it)}/>:
        !it.read&&<Button secondary disabled={busy} label="Прочитано" onPress={()=>void mark([it.id])}/>}
    </View>;
  }
  const actionable=visible.filter(it=>it.action==="review");
  const other=visible.filter(it=>it.action!=="review");
  return <Screen title="Уведомления" onBack={()=>router.canGoBack()?router.back():router.replace("/")} onRefresh={reload} refreshing={busy}>
    <Choices<Tab> label="" value={tab} options={[["feed","Лента"],["inbox","Входящие"],["outbox","Отправленные"]]}
      onSelect={v=>{setTab(v);setFocus(null);reload();}}/>
    <Button secondary label={(filter?pages.get(filter)||"Мемориал":"Все мемориалы")+" ▾"} onPress={()=>setChoose(!choose)}/>
    {choose&&<Choices<number|null> label="Мемориал" value={filter} options={[[null,"Все"],...pages.entries()]}
      onSelect={v=>{setFilter(v);setFocus(null);setChoose(false)}}/>}
    {focus&&<Button secondary label="Показать все заявки" onPress={()=>setFocus(null)}/>}
    <ErrorText error={error}/>
    {!!error&&<Button label="Повторить" onPress={reload}/>}
    {busy&&<ActivityIndicator color={colors.primary}/>}
    {tab==="feed"?<>
      {!busy&&!error&&!visible.length&&<Text style={s.subtitle}>Нет уведомлений по выбранным условиям.</Text>}
      {!!unread.length&&<Button label="Отметить показанные как прочитанные" secondary disabled={busy} onPress={()=>void mark(unread)}/>}
      {!!actionable.length&&<Text style={s.h2}>Требуют решения</Text>}
      {actionable.map(card)}
      {!!actionable.length&&!!other.length&&<Text style={s.h2}>Остальные уведомления</Text>}
      {other.map(card)}
    </>:<>
      {fresh.map(item=><CenterCard key={item.kind+"-"+item.id} item={item} api={api} reload={reload}/>)}
      {list.map(row=><KinRequestCard key={row.id} api={api} row={row} accessible={accessible} pending={pending} reload={reload}/>)}
      {!busy&&!error&&!list.length&&!fresh.length&&<Text style={s.text}>Здесь пока нет заявок.</Text>}
    </>}
  </Screen>;
}
