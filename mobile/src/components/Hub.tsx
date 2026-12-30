import {useScreenRefresh} from "../utils/useScreenRefresh";
import React,{useCallback,useState} from "react";
import { Pressable, Text, View } from "react-native";
import Icon from "@expo/vector-icons/MaterialCommunityIcons";
import {router,useFocusEffect} from "expo-router";
import {useSession} from "../auth/session";
import {Button, ErrorText, message} from "./UI";
import {styles as s,colors} from "../theme";

export function Bell(){
 const {api,user}=useSession();
 const [count,setCount]=useState(0);
 const generation=React.useRef(0);
 useScreenRefresh(useCallback(()=>{
   if(!user)return;
   const request=++generation.current;
   void api.notifications().then(data=>{if(request===generation.current)setCount(data.unread)}).catch(()=>{});
 },[api,user]),useCallback(()=>{generation.current++;},[]));
 if(!user)return null;
 return <Pressable accessibilityRole="button" accessibilityLabel={"Уведомления"+(count?", непрочитанных "+count:"")}
   onPress={()=>router.push("/notifications")} style={{width:48,height:48,alignItems:"center",justifyContent:"center"}}>
   <Icon name="bell-outline" size={27} color={colors.primary}/>
   {count>0&&<Text maxFontSizeMultiplier={1.2} style={{position:"absolute",top:0,right:0,backgroundColor:colors.primary,color:colors.bg,fontSize:13,fontWeight:"700",paddingHorizontal:5,borderRadius:10,overflow:"hidden"}}>{count>99?"99+":count}</Text>}
 </Pressable>
}

export function Favorite({id,initial,onChange}:{id:number;initial?:boolean;onChange?:(saved:boolean)=>void}){
 const {api,user}=useSession();
 const [saved,setSaved]=useState(initial);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 useFocusEffect(useCallback(()=>{
   if(!user||initial!==undefined)return;
   if(retry)setError("");
   let active=true;
   void api.favorites().then(rows=>{if(active){setSaved(rows.some(row=>row.id===id));setError("")}})
     .catch(e=>{if(active)setError(message(e))});
   return ()=>{active=false};
 },[api,user,id,initial,retry]));
 if(!user)return null;
 async function toggle(){
  if(saved===undefined||busy)return;
  setBusy(true);setError("");
  try{await api.favorite(id,!saved);setSaved(!saved);onChange?.(!saved)}
  catch(e){setError(message(e))}finally{setBusy(false)}
 }
 return <View style={{gap:6}}>
   {saved!==undefined?<Button secondary label={saved?"★ Убрать из избранного":"☆ В избранное"} busy={busy} onPress={()=>void toggle()}/>:
     !!error&&<Button secondary label="Обновить избранное" onPress={()=>setRetry(v=>v+1)}/>}
   {!!error&&<Text style={s.small}>Не удалось обновить избранное</Text>}
   <ErrorText error={error}/>
 </View>
}
