import React, {useState,useEffect} from "react";
import {Text,View} from "react-native";
import {router} from "expo-router";
import type {MobileApi} from "../api/client";
import {Button,Field,ErrorText,message} from "./UI";
import {styles as s} from "../theme";

export function PrivateRequest({api,id}:{api:MobileApi; id:number}) {
  const [allowed,setAllowed]=useState(false);
  const [note,setNote]=useState("");
  const [busy,setBusy]=useState(false);
  const [sent,setSent]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    void api.pageOptions(id).then(p=>{if(active)setAllowed(p.allow_access);})
      .catch(()=>{if(active)setAllowed(false);});
    return ()=>{active=false;};
  },[api,id]);
  async function submit(){
    if(busy||!allowed)return;
    setBusy(true);setError("");
    try{ await api.askToRead(id,note.trim());setSent(true); }
    catch(e){setError(message(e));}
    finally{setBusy(false);}
  }
  return <View style={s.card}>
    <Text style={s.h2}>Страница закрыта</Text>
    <Text style={s.text}>Доступ к материалам предоставляет владелец.</Text>
    {!api.hasSession()?<Button label="Войти в аккаунт" onPress={()=>router.push(`/m/${id}?signin=1`)}/>:
      sent?<Text style={s.text}>Запрос отправлен владельцу.</Text>:
      allowed&&<>
        <Field label="Сообщение владельцу" multiline maxLength={500} editable={!busy} value={note} onChangeText={setNote}/>
        <Button label="Запросить просмотр" busy={busy} onPress={()=>void submit()}/>
        <ErrorText error={error}/>
      </>}
  </View>;
}
