import {useState} from 'react'

export function NameFields({data,set,en}) {
  function change(key,value){
    const next={...data,[key]:value}
    if(next.no_patronymic) next.patronymic=''
    next.name=[next.surname,next.given_name,next.patronymic].filter(Boolean).map(s=>s.trim()).join(' ')
    set(next)
  }
  return <>
    {[['surname','Фамилия','Surname'],['given_name','Имя','First name'],['patronymic','Отчество','Patronymic']].map(([key,ru,eng])=>
      !(key==='patronymic'&&data.no_patronymic)&&<div className="form-group" key={key}>
        <label htmlFor={key}>{en?eng:ru}</label>
        <input type="text" required id={key} name={key} maxLength={100} pattern=".*\S.*" autoComplete="off" value={data[key]||''} onChange={e=>change(key,e.target.value)}/>
      </div>)}
    <label className="checkbox-label"><input type="checkbox" name="no_patronymic" checked={!!data.no_patronymic} onChange={e=>change('no_patronymic',e.target.checked)}/>{en?'No patronymic':'Без отчества'}</label>
  </>
}

export function PersonDate({side,data,set,en,onInput}){
  const field=side+'_date', year=side+'_year_only'
  const [mode,choose]=useState(data[year]?'year':!data[field]&&data.id?'unknown':'full')
  const title=side==='birth'?(en?'Birth date':'Дата рождения'):(en?'Date of death':'Дата ухода')
  return <div className="form-group">
    <label htmlFor={field}>{title}</label>
    <select style={{marginBottom:8}} aria-label={title+' · '+(en?'Precision':'Точность')} value={mode} onChange={e=>{
      choose(e.target.value)
      set({...data,[field]:'',[year]:null})
    }}>
      <option value="full">{en?'Exact date':'Точная дата'}</option>
      <option value="year">{en?'Year only':'Только год'}</option>
      <option value="unknown">{en?'Unknown':'Не знаю'}</option>
    </select>
    {mode!=='unknown'&&<input required type="text" id={field} name={field} inputMode="numeric" autoComplete="off"
      placeholder={mode==='year'?'ГГГГ':en?'DD.MM.YYYY':'ДД.ММ.ГГГГ'} maxLength={mode==='year'?4:10}
      pattern={mode==='year'?'[1-9][0-9]{3}':undefined}
      value={mode==='year'?data[year]??'':data[field]}
      onChange={mode==='year'?e=>set({...data,[year]:e.target.value.replace(/\D/g,'')||null}):onInput}/>}
  </div>
}
