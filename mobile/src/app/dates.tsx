import {PushSettings} from "../push/controls";
import React,{useEffect,useState} from "react";
import {router} from "expo-router";
import {ActivityIndicator,Text} from "react-native";
import {useSession} from "../auth/session";
import type {Preferences} from "../api/client";
import type {KinPerson} from "../utils/kin";
import {personDates} from "../utils/personDates";
import {DateField} from "../components/DateField";
import {CheckOption,Choices} from "../components/KinSearch";
import {Screen,Button,message,ErrorText} from "../components/UI";
import {styles as s,colors} from "../theme";

export default function Dates(){
 const {user,api}=useSession();
 const [prefs,setPrefs]=useState<Preferences>(),[pages,setPages]=useState<KinPerson[]>([]),
 [error,setError]=useState(""),[busy,setBusy]=useState(false),[saved,setSaved]=useState(false),[retry,refresh]=useState(0);
 useEffect(()=>{
   if(!user)return;let active=true;
   void Promise.all([api.preferences(),api.listMemorials(user)]).then(([p,list])=>{
     if(active){setPrefs(p);setPages(list.filter(p=>p.current_user_role==="owner"&&(p.owner_id==null||p.owner_id===user.id)))}
   }).catch(e=>{if(active)setError(message(e))});
   return ()=>{active=false};
 },[api,user,retry]);
 if(!user)return null;
 function edit(data:Partial<Preferences>){
   if(prefs){setPrefs({...prefs,...data});setSaved(false);setError("")}
 }
 async function save(){
   if(!prefs||busy)return;
   setBusy(true);setError("");
   try{
     personDates(prefs.birthday||"","");
     if(prefs.birthday&&prefs.birthday>new Date().toISOString().slice(0,10))throw Error("Дата рождения не может быть в будущем.");
     setPrefs(await api.preferences(prefs));setSaved(true);
   }catch(e){setError(message(e))}finally{setBusy(false)}
 }
 return <Screen title="Уведомления и даты" onBack={()=>router.back()}>
   <PushSettings key={user.id} api={api} uid={user.id}/>
   {prefs?<>
     <Text style={s.h2}>Для всего аккаунта</Text>
     {([["anniversaries","Памятные даты"],["signs","Новые знаки памяти"],["updates","Новые материалы и обновления"]] as const).map(([key,label])=>
       <CheckOption key={key} label={label} checked={prefs[key]} disabled={busy} onChange={v=>edit({[key]:v})}/>)}
     <Text style={s.h2}>Мой день рождения</Text>
     <Text style={s.small}>Укажите дату по желанию и выберите мемориал для поздравления. Вы можете убрать дату в любой момент.</Text>
     <DateField label="Моя дата рождения" value={prefs.birthday||""} editable={!busy} onChangeText={birthday=>edit({birthday:birthday||null,...(!birthday?{greeting_mid:null}:{})})}/>
     {!!prefs.birthday&&<>
       <Choices<number|null> label="Поздравление от мемориала" value={prefs.greeting_mid} disabled={busy} options={[[null,"Не поздравлять"],...pages.map(p=>[p.id,p.name] as [number,string])]} onSelect={greeting_mid=>edit({greeting_mid})}/>
       <Button label="Убрать дату и поздравление" disabled={busy} secondary onPress={()=>edit({birthday:null,greeting_mid:null})}/>
     </>}
     <Button label="Сохранить настройки" busy={busy} onPress={()=>void save()}/>
     {saved&&<Text style={s.text}>Настройки сохранены</Text>}
   </>:error?<Button label="Повторить" onPress={()=>{setError("");refresh(v=>v+1)}}/>:<ActivityIndicator color={colors.primary}/>}
   <ErrorText error={error}/>
 </Screen>
}
