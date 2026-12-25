import { Text, View } from "react-native";
import type {PersonDraft, Precision} from "../utils/personForm";
import {styles as s} from "../theme";
import {GenderSelect} from "./GenderSelect";
import {DateField} from "./DateField";
import {CheckOption, Choices} from "./KinSearch";
import {Button,Field} from "./UI";

export function PersonFields({value:p,onChange,busy}:{value:PersonDraft;onChange:(p:PersonDraft)=>void;busy:boolean}) {
  function edit(patch:Partial<PersonDraft>){if(!busy)onChange({...p,...patch});}
  return <>
    {p.legacy ? <>
      <Text style={s.h2}>{p.legacy}</Text>
      <Button secondary label="Указать ФИО по отдельности" disabled={busy} onPress={()=>edit({legacy:""})}/>
    </>:<>
      <Field label="Фамилия" maxLength={100} value={p.surname} onChangeText={surname=>edit({surname})} editable={!busy}/>
      <Field label="Имя" maxLength={100} value={p.given} onChangeText={given=>edit({given})} editable={!busy}/>
      {!p.none&&<Field label="Отчество" maxLength={100} value={p.patronymic} onChangeText={patronymic=>edit({patronymic})} editable={!busy}/>}
      <CheckOption label="Без отчества" checked={p.none} disabled={busy} onChange={none=>edit({none})}/>
    </>}
    <GenderSelect value={p.gender} onChange={gender=>edit({gender})}/>
    {p.gender==="female"&&<Field label="Девичья фамилия · необязательно" maxLength={255} editable={!busy} value={p.maiden} onChangeText={maiden=>edit({maiden})}/>}
    {(["birth","death"] as const).map(key=>{
      const item=p[key], type=key==="birth"?"рождения":"ухода";
      const update=(patch:Partial<typeof item>)=>edit({[key]:{...item,...patch}});
      return <View key={key} style={{gap:8}}>
        <Choices<Precision> label={"Дата "+type} value={item.mode} disabled={busy}
          options={[["date","Полная дата"],["year","Только год"],["unknown","Не знаю"]]}
          onSelect={mode=>update({mode,year:item.year||item.date.slice(0,4)})}/>
        {item.mode==="date"&&<DateField label={"Дата "+type} editable={!busy} value={item.date} onChangeText={date=>update({date})}/>}
        {item.mode==="year"&&<Field label={"Год "+type} editable={!busy} inputMode="numeric" maxLength={4} value={item.year} onChangeText={year=>update({year})}/>}
      </View>;
    })}
    {!p.unknown&&<Field label="Город или село рождения" maxLength={100} value={p.city} editable={!busy} onChangeText={city=>edit({city})}/>}
    <CheckOption label="Не знаю место рождения" disabled={busy} checked={p.unknown} onChange={unknown=>edit({unknown})}/>
    <Field label="О человеке" multiline value={p.description} editable={!busy} onChangeText={description=>edit({description})}/>
  </>;
}
