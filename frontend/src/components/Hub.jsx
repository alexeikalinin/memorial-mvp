import {useState,useRef,useEffect} from 'react'
import {Link,useLocation} from 'react-router-dom'
import api,{memorialsAPI} from '../api/client'
import {useLanguage} from '../contexts/LanguageContext'
import {useVisibleRefresh} from '../utils/useVisibleRefresh'
import './Hub.css'

export function Favorite({mid}){
  const {lang}=useLanguage()
  const [saved,set]=useState(null)
  const [error,fail]=useState(false)
  useEffect(()=>{
    let current=true
    api.get('/hub/favorites').then(r=>{if(current)set(r.data.some(m=>String(m.id)===String(mid)))}).catch(()=>fail(true))
    return ()=>{current=false}
  },[mid])
  return <button type="button" className="hub-pill" aria-pressed={!!saved} disabled={saved===null} onClick={async()=>{
    try{
      await api[saved?'delete':'put']('/hub/favorites/'+mid)
      set(!saved);fail(false)
    }catch{fail(true)}
  }}>{error?(lang==='en'?'Unavailable':'Недоступно'):saved?(lang==='en'?'★ Saved':'★ В избранном'):(lang==='en'?'☆ Save':'☆ В избранное')}</button>
}

function destination(n){
  if(n.action==='review') return '/kin?tab=requests&focus='+n.kind+'-'+n.ref
  if(n.action==='requests') return '/kin?tab=requests'
  if(n.action==='none') return null
  return '/memorials/'+n.mid+({voice:'?tab=chat&voice=1',signs:'?signs=1',memory:'?tab=memories'}[n.kind]||'')
}

export function Bell({preferences:settings,onPreferencesClose}){
  const {lang}=useLanguage()
  const t=(ru,en)=>lang==='en'?en:ru
  const dialog=useRef(null)
  const {key}=useLocation()
  const [list,set]=useState([])
  const [error,fail]=useState(false)
  const [filter,choose]=useState('')
  const [review,toggle]=useState(false)
  useEffect(()=>{
    if(settings)dialog.current.showModal()
  },[settings])
  const [revision,reload]=useState(0)
  useVisibleRefresh(()=>reload(i=>i+1))
  useEffect(()=>{
    let active=true
    if(!document.hidden)api.get('/hub/notifications').then(r=>{
      if(active){set(r.data.items);fail(false)}
    }).catch(()=>{if(active){set([]);fail(true)}})
    return ()=>{active=false}
  },[key,revision])
  async function read(rows){
    const ids=rows.filter(n=>!n.read).map(n=>n.id)
    if(!ids.length)return
    try{
      while(ids.length) await api.post('/hub/read',{ids:ids.splice(0,500)})
      reload(i=>i+1)
    }catch{fail(true)}
  }
  const unread=list.filter(n=>!n.read).length
  const rows=list.filter(n=>(!filter||String(n.mid)===filter)&&(!review||n.action==='review')).sort((a,b)=>Number(b.action==='review')-Number(a.action==='review'))
  return <>
    <button className="hub-bell" aria-label={t('Уведомления','Notifications')+' · '+unread} onClick={()=>{reload(i=>i+1);dialog.current.showModal()}}>
      <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M5 10a7 7 0 1 1 14 0c0 5 2 5 2 7H3c0-2 2-2 2-7M10 20q2 3 4 0"/></svg>
      {!!unread&&<b>{unread>99?'99+':unread}</b>}
    </button>
    <dialog ref={dialog} onClose={onPreferencesClose} className="hub-sheet" aria-labelledby="hub-heading">
      <div className="hub-top"><strong id="hub-heading">{settings?t('Настройки уведомлений','Preferences'):t('Уведомления','Notifications')}</strong>
        <button aria-label={t('Закрыть','Close')} onClick={()=>dialog.current.close()}>×</button></div>
      <div className="hub-body">
        {settings?<Preferences t={t} done={()=>{reload(i=>i+1);dialog.current.close()}}/>:<>
          <Link to="/kin?tab=requests" onClick={()=>dialog.current.close()}>{t('Заявки и приглашения','Requests and invitations')} →</Link>
          <select aria-label={t('Мемориал','Memorial')} value={filter} onChange={e=>choose(e.target.value)}>
            <option value="">{t('Все мемориалы','All memorials')}</option>
            {[...new Map(list.map(n=>[n.mid,n.name]))].map(([id,name])=><option key={id} value={id}>{name}</option>)}
          </select>
          <label><input type="checkbox" checked={review} onChange={e=>toggle(e.target.checked)}/> {t('Требуют решения','Needs review')}</label>
          {error?<p role="alert">{t('Не удалось обновить события','Refresh failed')}</p>:!rows.length&&<p>{t('Событий пока нет','No events')}</p>}
          {rows.some(n=>!n.read)&&<button onClick={()=>read(rows)}>{t('Отметить показанные прочитанными','Mark displayed as read')}</button>}
          {rows.map(n=>{
            const to=destination(n)
            const content=<><small>{!n.read?'● ':''}{new Date(n.created_at).toLocaleDateString(lang)} · {n.name}</small>{n.text}{n.action==='review'&&<strong>{t('Рассмотреть →','Review →')}</strong>}</>
            return to?<Link key={n.id} to={to} onClick={()=>{read([n]);dialog.current.close()}}>{content}</Link>:<button key={n.id} onClick={()=>read([n])}>{content}</button>
          })}
        </>}
      </div>
    </dialog>
  </>
}

function Preferences({t,done}){
  const [data,set]=useState(null)
  const [pages,show]=useState([])
  const [error,fail]=useState(false)
  useEffect(()=>{
    Promise.all([api.get('/hub/preferences'),memorialsAPI.list(null,true)]).then(([r,p])=>{
      const own=p.data.filter(m=>m.current_user_role==='owner')
      show(own)
      set({...r.data,greeting_mid:own.some(m=>m.id===r.data.greeting_mid)?r.data.greeting_mid:null})
    }).catch(()=>fail(true))
  },[])
  return <>
    {error&&<p role="alert">{t('Проверьте дату и подключение','Check date and connection')}</p>}
    {data&&<form onSubmit={async e=>{
      e.preventDefault()
      try{await api.put('/hub/preferences',{...data,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||data.timezone});done()}catch{fail(true)}
    }}>
      {Object.entries({signs:t('Знаки памяти','Remembrance'),updates:t('Материалы и голос','Media and voice'),anniversaries:t('Дни рождения и дни памяти','Birthdays and remembrance dates')}).map(([key,label])=>
        <label key={key}><input type="checkbox" checked={data[key]} onChange={e=>set({...data,[key]:e.target.checked})}/> {label}</label>)}
      <label>{t('Поздравление в мой день рождения','Birthday greeting')}
        <select value={data.greeting_mid||''} onChange={e=>set({...data,greeting_mid:Number(e.target.value)||null,birthday:e.target.value?data.birthday:null})}>
          <option value="">{t('Отключено','Off')}</option>
          {pages.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </label>
      {data.greeting_mid&&<label>{t('Моя дата рождения','My birthday')}<input required type="date" value={data.birthday||''} onChange={e=>set({...data,birthday:e.target.value})}/>
        <small>{t('В этот день здесь появится поздравление. Если есть воспоминание о дне рождения, добавим отрывок.','A greeting will appear here that day, with a birthday memory excerpt if available.')}</small></label>}
      <button>{t('Сохранить','Save')}</button>
    </form>}
  </>
}
