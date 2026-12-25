import React,{useEffect,useState} from "react";
import {ActivityIndicator,Platform,Text,View} from "react-native";
import * as DocumentPicker from "expo-document-picker";
import {File,Paths} from "expo-file-system";
import type {MobileApi,UploadFile,Voice} from "../api/client";
import {styles as s,colors} from "../theme";
import {AudioPlayer} from "./MediaPlayers";
import {CheckOption} from "./KinSearch";
import {Button,Field,ErrorText,message} from "./UI";

function VoiceSample({bytes}:{bytes:Uint8Array}){
 const [uri,setUri]=useState(""),[failed,setFailed]=useState(false);
 useEffect(()=>{
   let active=true;
   let cleanup:()=>void=()=>{};
   void Promise.resolve().then(()=>{
   if(!active)return;
   try{
     if(Platform.OS==="web"){
       const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:"audio/mpeg"}));
       cleanup=()=>URL.revokeObjectURL(url);setUri(url);
     }else{
       const file=new File(Paths.cache,`voice-preview-${Date.now()}.mp3`);
       cleanup=()=>{if(file.exists)file.delete()};
       file.create();file.write(bytes);setUri(file.uri);
     }
   }catch{setFailed(true)}
   });
   return ()=>{active=false;try{cleanup()}catch{/* The OS may have cleared its cache. */}};
 },[bytes]);
 return failed?<Text style={s.error}>Не удалось открыть запись. Попробуйте снова.</Text>:uri?<AudioPlayer source={{uri}}/>:null;
}

export function VoiceManager({api,id}:{api:MobileApi;id:number}){
 const [voices,setVoices]=useState<Voice[]>(),[busy,setBusy]=useState(false),[error,setError]=useState(""),
   [files,setFiles]=useState<UploadFile[]>([]),[name,setName]=useState(""),[consent,setConsent]=useState(false),
   [sample,setSample]=useState<{label:string;bytes:Uint8Array}>(),[revision,reload]=useState(0),[notice,setNotice]=useState("");
 useEffect(()=>{
    let active=true;
    void api.voices(id).then(r=>{if(active)setVoices(r.voices)})
      .catch(e=>{if(active)setError(message(e))});
    return ()=>{active=false};
 },[api,id,revision]);
 async function run(task:()=>Promise<void>){
    if(busy)return;setBusy(true);setError("");setNotice("");setSample(undefined);
    try{await task()}catch(e){setError(message(e))}finally{setBusy(false)}
 }
 async function pick(){
   const result=await DocumentPicker.getDocumentAsync({multiple:true,type:["audio/*","video/*"],copyToCacheDirectory:true});
   if(result.canceled)return;
   if(result.assets.length>20||result.assets.some(f=>(f.size||0)>100*1024*1024))throw Error("Выберите до 20 файлов, каждый до 100 МБ.");
   setFiles(result.assets);setConsent(false);
 }
 return <>
   <Text style={s.h2}>Голос мемориала</Text>
   <Text style={s.small}>Активный голос звучит в новых ответах. Сохранённые записи останутся прежними.</Text>
   {!voices&&!error&&<ActivityIndicator color={colors.primary}/>}
   {voices?.map(v=><View key={v.id} style={s.card}>
     <Text style={s.text}>{v.name||"Голос №"+v.id}{v.active?" · выбран":""}</Text>
     {v.state==="ready"?<>
       {v.provider==="fish_audio"&&<Button secondary disabled={busy} label="Пример звучания" onPress={()=>void run(async()=>{
         setSample({label:v.name,bytes:await api.previewVoice(id,v.id)});
       })}/>}
       {!v.active&&<Button label="Выбрать голос" disabled={busy} onPress={()=>void run(async()=>{
          await api.selectVoice(id,v.id);reload(n=>n+1);setNotice("Голос выбран.");
       })}/>}
     </>:<Text style={s.small}>{v.state==="failed"?"Не удалось создать голос":"В обработке"}</Text>}
   </View>)}
   <Button label="Обновить список" secondary disabled={busy} onPress={()=>{setError("");reload(v=>v+1)}}/>
   {sample&&<View style={s.card}><Text style={s.text}>{sample.label}</Text><VoiceSample bytes={sample.bytes}/></View>}
   <Text style={s.h2}>Создать копию голоса</Text>
   <Text style={s.small}>Выберите до 20 записей голоса или видео до 100 МБ каждое. Лучше всего подойдёт минута чистой речи одного человека без музыки.</Text>
   <Button secondary label={files.length?"Заменить файлы":"Выбрать аудио или видео"} disabled={busy} onPress={()=>void run(pick)}/>
   {!!files.length&&<>
     {files.map((f,i)=><Text key={i} style={s.small}>{f.name}</Text>)}
     <Field label="Название голоса" maxLength={80} editable={!busy} value={name} onChangeText={setName}/>
     <CheckOption label="У меня есть право использовать эти записи и создать копию голоса" checked={consent} disabled={busy} onChange={setConsent}/>
     {files.length===1&&<Button secondary label="Послушать очищенный образец" disabled={!consent||busy} onPress={()=>void run(async()=>{
       setSample({label:"Очищенный образец",bytes:await api.cleanVoice(id,files[0])});
     })}/>}
     <Text style={s.small}>При создании аудио передаётся сервису синтеза речи. Используется лимит тарифа.</Text>
     <Button label="Создать копию голоса" disabled={!consent||busy} onPress={()=>void run(async()=>{
       await api.uploadVoice(id,files,name);setConsent(false);setFiles([]);setName("");setNotice("Записи приняты.");reload(n=>n+1);
     })}/>
   </>}
   {busy&&<ActivityIndicator color={colors.primary}/>}
   {!!notice&&<Text style={s.text}>{notice}</Text>}
   <ErrorText error={error}/>
 </>
}
