import React, { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { ActivityIndicator, Text } from "react-native";
import { useSession } from "../auth/session";
import { Button, ErrorText, message } from "./UI";
import { KinSearch } from "./KinSearch";
import { relationships, type KinRelation } from "../utils/kin";
import { colors, styles as s } from "../theme";
import type { Memorial } from "../api/client";

export function RelativeChooser({id,relation,onDone,onCancel}:{
  id:number;
  relation?:KinRelation;
  onDone:()=>void;
  onCancel?:()=>void;
}) {
  const [notice,setNotice]=useState("");
  const {user,api}=useSession();
  const [pages,setPages]=useState<Memorial[]>(), [query,setQuery]=useState("");
  const [error,setError]=useState(""), [attempt,retry]=useState(0);
  useFocusEffect(useCallback(()=>{
    if(attempt)setError("");
    let active=true;
    if(!user)return;
    void api.listMemorials(user).then(rows=>{if(active)setPages(rows)})
      .catch(e=>{if(active)setError(message(e))});
    return ()=>{active=false;};
  },[user,api,attempt]));
  const own=pages?.filter(page=>page.current_user_role==="owner" && (page.owner_id==null || page.owner_id===user?.id));
  const source=own?.find(page=>page.id===id);
  if(notice)return <>
    <Text accessibilityLiveRegion="polite" style={s.text}>{notice}</Text>
    <Button label="Вернуться в дерево" onPress={onDone}/>
  </>;
  return <>
    {onCancel&&<Button label="Вернуться к карточке" secondary onPress={onCancel}/>}
    {error?<><ErrorText error={error}/><Button label="Повторить" onPress={()=>{setError("");retry(n=>n+1)}}/></>:
      !pages?<ActivityIndicator color={colors.primary}/>:source&&own?<React.Fragment>
        <Text style={s.text}>{source.name}{relation?" · "+relationships[relation]:""}</Text>
        <KinSearch api={api} pages={own} source={source} initialRelation={relation} onLinked={setNotice}
          accessible={new Set(pages.map(page=>page.id))} query={query} onQuery={setQuery}/>
      </React.Fragment>:<Text style={s.text}>Связать мемориалы может владелец исходной страницы.</Text>}
  </>;
}
