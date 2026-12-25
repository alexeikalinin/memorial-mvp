import React, { useState } from "react";
import { Text, View } from "react-native";
import type { MobileApi } from "../api/client";
import type { CenterItem } from "../utils/kin";
import { relationships, roles } from "../utils/kin";
import { styles as s } from "../theme";
import { Button, ErrorText, message } from "./UI";

const titles = {access:"Запрос доступа",family:"Родство",transfer:"Передача страницы",memory:"Воспоминание на проверке",kin:"Заявка"};
const accept = {access:"Предоставить доступ",family:"Подтвердить родство",transfer:"Принять владение",memory:"Опубликовать",kin:"Подтвердить"};

export function CenterCard({item,api,reload}: {item:CenterItem;api:MobileApi;reload:()=>void}) {
  const [choice,setChoice]=useState<"accept"|"reject"|"cancel">();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const {kind,mid,id,incoming,role,relationship}=item;
  async function submit() {
    if(!choice||busy)return;
    setBusy(true);setError("");
    try {
      switch(kind){
        case "access": await api.reviewAccess(mid,id,choice==="accept"?"approve":"reject");break;
        case "memory": await (choice==="accept"?api.approveMemory(mid,id):api.rejectMemory(mid,id));break;
        case "transfer": await api.respondToTransfer(id,choice);break;
        case "family": await api.reviewFamily(id,choice);break;
        default: return;
      }
      reload();
    }catch(e){setError(message(e));}
    finally{setBusy(false);}
  }
  const permission=role==="editor" ? roles.editor : roles.viewer;
  return <View style={s.card}>
    <Text style={s.small}>{titles[kind]}{kind==="access"?" · "+permission:""}</Text>
    <Text style={s.h2}>{item.title}</Text>
    {kind==="family" && !!relationship && <Text style={s.text}>{relationships[relationship as keyof typeof relationships]||relationship}</Text>}
    <Text style={s.text}>{item.detail}</Text>
    {incoming&&kind==="access"&&role==="editor"&&<Text style={s.subtitle}>Редактор сможет изменять материалы страницы.</Text>}
    {choice ? <>
      <Text style={s.text}>{choice==="accept"?accept[kind]+"?":choice==="reject"?"Отклонить обращение?":"Отозвать обращение?"}</Text>
      <Button label="Подтвердить" busy={busy} onPress={()=>void submit()}/>
      <Button secondary label="Вернуться" disabled={busy} onPress={()=>setChoice(undefined)}/>
    </> : incoming ? <>
      <Button label={accept[kind]} onPress={()=>setChoice("accept")}/>
      <Button secondary label="Отклонить" onPress={()=>setChoice("reject")}/>
    </> : (kind==="transfer"||kind==="family") ?
      <Button secondary label="Отозвать" onPress={()=>setChoice("cancel")}/> : <Text style={s.small}>Ожидает решения</Text>}
    <ErrorText error={error}/>
  </View>;
}
