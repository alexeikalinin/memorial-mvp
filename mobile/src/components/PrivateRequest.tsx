import React, {useState,useEffect} from "react";
import {Text,View} from "react-native";
import {router} from "expo-router";
import type {MobileApi} from "../api/client";
import {Button,Field,ErrorText,message} from "./UI";
import {styles as s} from "../theme";

export function PrivateRequest({api,id,available,editor=false}:{
  api:MobileApi; id:number; available?:boolean; editor?:boolean;
}) {
  const [expanded,setExpanded]=useState(false);
  const [allowed,setAllowed]=useState(false);
  const [note,setNote]=useState("");
  const [busy,setBusy]=useState(false);
  const [sent,setSent]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{
    if(available!==undefined)return;
    let active=true;
    void api.pageOptions(id).then(p=>{if(active)setAllowed(p.allow_access);})
      .catch(()=>{if(active)setAllowed(false);});
    return ()=>{active=false;};
  },[api,id,available]);
  async function submit(){
    if(busy||!(available??allowed))return;
    setBusy(true);setError("");
    try{ await api.askToRead(id,note.trim(),editor?"editor":"viewer");setSent(true); }
    catch(e){setError(message(e));}
    finally{setBusy(false);}
  }
  if(available!==undefined&&(!available||!api.hasSession()))return null;
  if(available&&!expanded)return <Button secondary label={editor?"Попросить права редактора":"Запросить доступ"} onPress={()=>setExpanded(true)}/>;
  return <View style={s.card}>
    {available?<Text style={s.text}>{editor
      ?"Редактор может менять сведения и добавлять материалы."
      :"С разрешения владельца мемориал появится в списке доступных вам страниц."}</Text>:<>
      <Text style={s.h2}>Страница закрыта</Text>
      <Text style={s.text}>Доступ к материалам предоставляет владелец.</Text>
    </>}
    {!api.hasSession()?<Button label="Войти в аккаунт" onPress={()=>router.push(`/m/${id}?signin=1`)}/>:
      sent?<Text style={s.text}>Запрос отправлен владельцу.</Text>:
      (available??allowed)&&<>
        <Field label="Сообщение владельцу" multiline maxLength={500} editable={!busy} value={note} onChangeText={setNote}/>
        <Button label={editor?"Отправить запрос":"Запросить просмотр"} busy={busy} onPress={()=>void submit()}/>
        {available&&<Button secondary label="Отмена" disabled={busy} onPress={()=>setExpanded(false)}/>}
        <ErrorText error={error}/>
      </>}
  </View>;
}
