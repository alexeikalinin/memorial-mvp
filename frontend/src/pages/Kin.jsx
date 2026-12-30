import { useVisibleRefresh } from '../utils/useVisibleRefresh'
import {Favorite} from '../components/Hub'
import {useCallback, useEffect, useRef, useState} from 'react'
import {Link, Navigate, useLocation, useSearchParams} from 'react-router-dom'
import api, {memorialsAPI, familyAPI, accessAPI} from '../api/client'
import {useLanguage} from '../contexts/LanguageContext'
import {useAuth} from '../context/AuthContext'
import './Kin.css'

const relation = {sibling:['Брат или сестра','Sibling'],parent:['Родитель','Parent'],child:['Сын или дочь','Child'],spouse:['Супруг или супруга','Spouse']}
const permission = {viewer:['Только просмотр','View only'],editor:['Редактирование','Edit']}
function choices(values, t) {
  return Object.entries(values).map(([key,names])=><option key={key} value={key}>{t(...names)}</option>)
}
function summary(m) {
  return [m.name,m.maiden_name && '('+m.maiden_name+')',[m.birth_year,m.death_year].filter(Boolean).join('–'),m.town].filter(Boolean).join(' · ')
}

export function KinEntry(){
  const {user,isLoading}=useAuth()
  const location=useLocation()
  if(isLoading) return null
  if(!user) return <Navigate replace to="/login" state={{from:{pathname:'/kin'+location.search+location.hash}}}/>
  const params=new URLSearchParams(location.search)
  if(!params.has('source') && (!params.has('tab')||params.get('tab')==='find')){
    params.set('scope','public')
    return <Navigate replace to={'/?'+params+location.hash}/>
  }
  return <Kin key={user.id+":"+location.key}/>
}

export function Kin({embedded=false,searchText,onSearch,onRemember}){
  const {lang}=useLanguage()
  const t=useCallback((ru,en)=>lang==='en'?en:ru,[lang])
  const [params]=useSearchParams()
  const tab=params.get('tab')||'find'
  const [pages,setPages]=useState([])
  const [source,setSource]=useState(params.get('source')||'')
  const [requests,setRequests]=useState([])
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const [error,setError]=useState('')
  const [others,setOthers]=useState([])
  const refresh=async()=>{
    const [r,c]=await Promise.all([api.get('/kin/requests'),api.get('/kin/center')])
    setRequests(r.data)
    setOthers(c.data.filter(i=>i.kind!=='kin'))
  }
  useEffect(()=>{
    Promise.all([tab==='requests'&&refresh(),memorialsAPI.list(null,true).then(({data})=>{
      const mine=data.filter(m=>m.current_user_role==='owner')
      setPages(mine)
      setSource(s=>mine.some(m=>String(m.id)===s)?s:String(mine[0]?.id||''))
    })]).catch(()=>setError(t('Не удалось загрузить страницы','Could not load pages')))
  },[t,tab])
  async function run(work){
    if(busy)return
    setBusy(true);setError('');setNotice('')
    try{await work()}catch(e){
      const reason=e.response?.data?.detail
      window.scrollTo(0,0)
      setError(typeof reason==='string'?reason:t('Не удалось выполнить действие. Попробуйте ещё раз.','Could not complete this action. Please retry.'))
    }finally{setBusy(false)}
  }
  const requestsTab=tab==='requests'
  useVisibleRefresh(()=>refresh().catch(()=>setError(t('Не удалось обновить заявки','Could not update requests'))),requestsTab&&!busy)
  const inTree=tab==='find'&&params.has('source')
  const filtered=!!source&&params.has('source')&&requestsTab
  const scopedRequests=filtered?requests.filter(r=>[r.target?.id,r.source?.id].some(id=>String(id)===source)):requests
  const scopedOthers=filtered?others.filter(r=>String(r.mid)===source):others
  const selectPage=pages.length>0 && <label>{t('Мой мемориал','My memorial')}
    <select value={source} onChange={e=>{setSource(e.target.value);setNotice('');setError('')}}>
      {pages.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
    </select></label>
  const props={t,source,selectPage,run,refresh,setNotice,setError}
  return <div className={embedded?"kin directory-public":"kin"}>
    {!embedded&&<Link to={params.has('source')&&source?'/memorials/'+source+(inTree?'?tab=family':''):'/'}>← {t('Назад','Back')}</Link>}
    {!embedded&&<h1>{tab==='settings'?t('Настройки мемориала','Memorial settings'):requestsTab?t('Заявки','Requests'):t('Выбрать родственника','Choose a relative')}</h1>}
    {filtered&&<p>{pages.find(m=>String(m.id)===source)?.name} · <Link to="/kin?tab=requests">{t('Все заявки','All requests')}</Link></p>}
    {notice&&<p role="status">{notice}</p>}
    {error&&<p role="alert">{error}</p>}
    <fieldset disabled={busy}>
      {tab==='find'?<Find {...props} searchText={searchText} onSearch={onSearch} onRemember={onRemember}/>:tab==='settings'?<Visibility {...props} key={source}/>:
        <Inbox {...props} requests={scopedRequests} others={scopedOthers}/>}
    </fieldset>
  </div>
}

function Find({t,source,selectPage,run,setNotice,searchText,onSearch,onRemember}){
  const [params]=useSearchParams()
  const {hash,state}=useLocation()

  const [localQuery,setLocalQuery]=useState(hash.slice(1)||params.get('q')||'')
  const query=searchText??localQuery
  const setQuery=onSearch??setLocalQuery
  const requestedRelation=Object.hasOwn(relation,params.get('relation'))?params.get('relation'):''
  const inTree=params.has('source')
  const codeMode=/^(VSP-|https?:|#?\d+$)/i.test(query.trim())
  const [family,linkFamily]=useState(false)
  const [years,setYears]=useState({})
  const [story,setStory]=useState('')
  const [writing,setWriting]=useState(false)
  const [town,setTown]=useState('')
  const [rows,setRows]=useState(null)
  const [person,setPerson]=useState(null)
  const [kind,setKind]=useState('')
  const [role,setRole]=useState('')
  const [message,setMessage]=useState('')
  const searchVersion=useRef(0)
  const submittedTarget=useRef()
  const reset=()=>{searchVersion.current++;setPerson(null);setRows(null);setNotice('')}
  async function lookup(target){
    if(codeMode)return (await api.post('/kin/resolve',{code:query.trim()})).data
    const {data}=await api.get('/kin/search',{params:{q:query.trim(),...years,town,target,public_only:!inTree}})
    return inTree?data:data.filter(item=>item.is_public)
  }
  useVisibleRefresh(async()=>{
    const version=++searchVersion.current
    try {
      const current=await lookup(submittedTarget.current)
      if(version!==searchVersion.current)return
      setRows(current)
      if(person){
        const match=current.find(item=>item.id===person.id)
        setPerson(match||null)
        if(!match)setNotice(t('Страница больше недоступна в поиске.','This page is no longer listed.'))
      }
    } catch { /* Leave the last successful response visible when offline. */ }
  },rows!==null&&!writing&&!message&&!family&&!role)

  function search(target){
    run(async()=>{
      reset()
      onRemember?.()
      if(/^#?\d+$/.test(query.trim())){
        window.location.assign(import.meta.env.BASE_URL+'m/'+Number(query.trim().replace('#','')))
        return
      }
      const link=codeMode&&query.trim().match(/^https:\/\/vspomin\.ai\/(?:app\/)?m\/(\d+)\/?(?:#.*)?$/i)
      if(link){window.location.assign(import.meta.env.BASE_URL+'m/'+link[1]);return}
      submittedTarget.current=target
      const version=++searchVersion.current
      const data=await lookup(target)
      if(version!==searchVersion.current)return
      setRows(data)
      if(target&&data.length===1){setPerson(data[0]);setKind(requestedRelation);linkFamily(inTree&&data[0].allow_family!==false);setRole(data[0].allow_access===false||data[0].owned||params.has("source")?"":"viewer")}
    })
  }
  const initialSearch=useRef(()=>{if(hash||params.get('q')||(state?.openDirect&&query))search(params.get('target')||undefined)})
  useEffect(()=>{initialSearch.current()},[])
  async function submit(){
    if(person.owned){
      await familyAPI.createRelationship(source,{related_memorial_id:person.id,relationship_type:kind,is_public:false})
      setNotice(t('Связь сохранена. Откройте семейное дерево.','Saved. Open the family tree.'))
      setPerson(null)
    }else{
      await api.post('/kin/requests',{target_id:person.id,source_id:kind?Number(source):null,relationship_type:kind||null,
        role:role||null,code:codeMode?query.trim():null,message})
      setNotice(t('Заявка отправлена. Статус можно проверить в уведомлениях.','Request sent. Check the status under notifications.'))
      setPerson(null);setRows(null)
    }
  }
  return <>
    {!person&&<section>
      <form onSubmit={e=>{e.preventDefault();search()}}>
        <label>{t('Имя, фамилия, ID, код или ссылка','Name, ID, code or link')}
          <input required minLength={codeMode?1:2} maxLength={255} autoComplete="off" value={query}
            placeholder={codeMode?'VSP-XXXX-XXXX-XXXX-XXXX':t('Например, Анна Соколова','For example, Anna Smith')}
            onChange={e=>{setQuery(e.target.value);reset()}}/></label>
        {!codeMode&&<details><summary>{t('Город и годы жизни','Town and years')}</summary>
          <label>{t('Город рождения','Birth town')}<input maxLength={100} value={town} onChange={e=>{setTown(e.target.value);reset()}}/></label>
          <div className="kin-fields">{['birth','death'].map(field=>{
            const key=field+'_year', approx=field+'_approx'
            const title=field==='birth'?t('Год рождения','Birth year'):t('Год ухода','Year of death')
            return <div key={field}>
              <label>{title}
                <input inputMode="numeric" pattern="[0-9]{4}" maxLength={4} placeholder={years[approx]?t('Примерный год','Approximate year'):t('ГГГГ','YYYY')}
                  value={years[key]||''} required={!!years[approx]} onChange={e=>{setYears({...years,[key]:e.target.value.replace(/[^0-9]/g,'')||undefined});reset()}}/>
              </label>
              <label className="kin-check"><input type="checkbox" aria-label={title+' ±5'} checked={!!years[approx]}
                onChange={e=>{setYears({...years,[approx]:e.target.checked});reset()}}/>{t('Не помню точно (±5 лет)','Not sure (±5 years)')}</label>
            </div>
          })}</div>
        </details>}
        <button className="primary" disabled={query.trim().length<(codeMode?1:2)}>{t('Найти мемориал','Search')}</button>
      </form>
    </section>}
    {rows && !person && <section>
      {!rows.length?<p>{t('Совпадений нет. Проверьте написание или попросите у семьи ссылку.','No matches. Check spelling or ask the family for a link.')}</p>:
        rows.map(m=><button key={m.id} onClick={()=>{linkFamily(inTree&&m.allow_family!==false);setPerson(m);setStory('');setWriting(false);window.scrollTo(0,0);setKind(requestedRelation);setRole('');setMessage('')}}>{summary(m)} ›</button>)}
      {params.has('source')&&source&&<Link to={'/memorials/'+source+'?tab=family'}>{t('Вернуться в дерево и добавить личную карточку','Return to your tree to add a private card')}</Link>}
    </section>}
    {person&&<section>
      <button onClick={()=>{setPerson(null);linkFamily(false);setRole('');setMessage('');setWriting(false)}}>← {t('К результатам','Results')}</button>
      <h2>{summary(person)}</h2>
      {(person.is_public||person.owned)&&<Link to={(person.owned?'/memorials/':'/m/')+person.id}>{t('Открыть страницу','Open page')}</Link>}
      {!person.owned&&!codeMode&&person.allow_memories!==false&&<>
        <button aria-expanded={writing} onClick={()=>{setWriting(!writing);linkFamily(false);setRole('');setKind('')}}>{t('Поделиться воспоминанием','Share a memory')}</button>
        {writing&&<form onSubmit={e=>{e.preventDefault();run(async()=>{
          await api.post('/kin/'+person.id+'/memory',{content:story.trim()})
          setWriting(false);setStory('');setNotice(t('Воспоминание отправлено владельцу на проверку','Sent to the owner for review'))
          window.scrollTo(0,0)
        })}}>
          <label>{t('Ваше воспоминание','Your memory')}<textarea required maxLength={5000} value={story} onChange={e=>setStory(e.target.value)}/></label>
          <p>{t('Владелец увидит ваше имя. История появится в мемориале после одобрения.','The owner sees your name. Your story appears only after approval.')}</p>
          <button className="primary" disabled={!story.trim()}>{t('Отправить на проверку','Submit for review')}</button>
        </form>}
      </>}
      {(person.is_public||person.owned)&&<Favorite mid={person.id}/>}
      {!writing&&<>
        {!person.owned&&person.allow_access!==false&&<button aria-pressed={!family&&!!role} onClick={()=>{linkFamily(false);setKind('');setRole('viewer')}}>{t('Запросить просмотр','Request viewing access')}</button>}
        {source&&person.allow_family!==false&&<button aria-pressed={family} onClick={()=>{linkFamily(true);setRole('')}}>{t('Добавить в семейное дерево','Add to family tree')}</button>}
        {family&&<>
          {selectPage}
          <label>{t('Кем приходится найденный человек выбранному родственнику?','How are they related?')}
            <select value={kind} onChange={e=>setKind(e.target.value)}><option value="">{t('Выберите родство','Choose relationship')}</option>{choices(relation,t)}</select>
          </label>
          <p>{t('Родство добавит связь в дерево. Закрытые материалы останутся закрытыми.','A family link does not grant viewing access.')}</p>
          {!person.owned&&person.allow_access!==false&&<label className="kin-check"><input type="checkbox" checked={!!role} onChange={e=>setRole(e.target.checked?'viewer':'')}/>{t('Также запросить просмотр','Also request viewing access')}</label>}
        </>}
        {(family||role)&&<>
          {!person.owned&&<label>{t('Сообщение семье','Message to family')}{family?' *':''}
            <textarea required={family} placeholder={t('Откуда вы знаете этого человека?','How do you know this person?')} maxLength={500} value={message} onChange={e=>setMessage(e.target.value)}/></label>}
          <button className="primary" disabled={family&&(!kind||Number(source)===person.id||(!person.owned&&!message.trim()))} onClick={()=>run(submit)}>
            {person.owned?t('Связать страницы','Link pages'):t('Отправить заявку','Send request')}</button>
        </>}
      </>}
    </section>}
  </>
}

function Visibility({t,source,selectPage,run,setNotice,setError}){
  const [settings,set]=useState(null)
  const saved=useRef(null)
  const [params]=useSearchParams()
  const chatOnly=params.get('section')==='chat'
  const path='/kin/'+source+'/privacy'
  useEffect(()=>{
    if(!source)return
    let active=true
    api.get(path).then(r=>{if(active){saved.current=r.data;set(r.data)}}).catch(()=>{if(active)setError(t('Не удалось загрузить настройки','Could not load settings'))})
    return ()=>{active=false}
  },[source,path,t,setError])
  const modes=[
    [true,true,t('Публичный','Public')],
    [true,false,t('По ссылке','Anyone with the link')],
    [false,false,t('Закрытый','Private')]
  ]
  const fields=[
    ['allow_access',t('Разрешить запросы по ссылке','Allow requests via link')],
    ['allow_family',t('Предложения родства','Family links')],
    ['allow_memories',t('Воспоминания на проверку','Story submissions')],
    ['allow_signs',t('Знаки памяти','Signs of remembrance')],
    ['allow_chat',t('Диалог с мемориалом','Memorial chat')],
    ['allow_family_context',t('Использовать в диалоге воспоминания из моих связанных страниц','Use memories from my related pages in chat')]
  ]
  const [preview,show]=useState(null)
  const [dirty,changed]=useState(false)
  function change(next){changed(true);set({...settings,...next});show(null);setNotice('');setError('')}
  return <section>{selectPage||<Link to="/memorials/new">{t('Создать мемориал','Create a memorial')}</Link>}
    {settings&&<>
      {!chatOnly&&<><div className="hub-tools">{modes.map(([is_public,listed,title])=><button key={title}
        aria-pressed={settings.is_public===is_public&&settings.listed===listed}
        onClick={()=>change({is_public,listed,...(!is_public&&settings.is_public?{allow_access:false}:{})})}>{title}</button>)}</div>
      <p>{settings.listed?t('Страницу можно найти по имени и открыть без входа.','Searchable by name. Anyone can read this page.'):settings.is_public?t('В поиске страницы нет. Любой, кто получил ссылку, может прочитать материалы.','Unlisted. Anyone with the link can read the page.'):t('В поиске страницы нет. Читать могут только участники.','Unlisted. Only members can read the page.')}</p>
      {settings.listed&&<p>{t('В поиске видны имя, прежняя фамилия, годы жизни и город. Нужна дата ухода.','Search shows the name, former surname, years and town. A date of death is required.')}</p>}
      {settings.listed&&<label>{t('Город рождения','Birth town')}<input type="text" maxLength={100} value={settings.town||''} onChange={e=>change({town:e.target.value})}/></label>}
      </>}
      {fields.map(([key,label],i)=>(i>=4)===chatOnly&&<div key={key}>
        {i===4&&<h2 id="chat">{t('Диалог и голос','Chat and voice')}</h2>}
        <label className="kin-check">
        <input type="checkbox" disabled={key==='allow_family_context'&&!settings.allow_chat} checked={!!settings[key]} onChange={e=>change({[key]:e.target.checked})}/>{label}
      </label></div>)}
      {!chatOnly&&<p>{t('Права участников и ранее отправленные заявки сохранятся. Старый семейный код перестанет действовать.','Existing rights and pending requests remain. The old family code will stop working.')}</p>}
      <button className="primary" onClick={()=>run(async()=>{
        // Merge only changes from this form. A phone may have updated the other section.
        const {data:latest}=await api.get(path)
        const update={...latest}
        const groups=[['listed','is_public'],['town'],...fields.map(([name])=>[name])]
        for(const keys of groups){
          const differs=(a,b)=>keys.some(key=>a[key]!==b[key])
          if(!differs(settings,saved.current))continue
          if(differs(latest,saved.current)&&differs(settings,latest)){
            setError(t('Настройка изменилась на другом устройстве. Обновите страницу и проверьте её.','This setting changed on another device. Reload and review it.'))
            window.scrollTo(0,0)
            return
          }
          for(const key of keys)update[key]=settings[key]
        }
        const {data}=await api.put(path,update)
        saved.current=data
        set(data);show(null);changed(false);setNotice(t('Настройки сохранены','Settings saved'));window.scrollTo(0,0)
      })}>{t('Сохранить настройки','Save settings')}</button>
      {!chatOnly&&<button disabled={dirty} onClick={()=>run(async()=>{
        const r=await fetch(api.defaults.baseURL+'/memorials/'+source,{credentials:'omit'})
        if(!r.ok&&![401,403,404].includes(r.status))throw Error()
        show(r.ok?await r.json():{})
      })}>{t('Что видит гость после сохранения','Saved guest view')}</button>}
      {preview&&<section>{preview.name?<><h3>{preview.name}</h3><p>{preview.description}</p><Link to={'/m/'+source}>{t('Открыть страницу','Open page')}</Link></>:t('Страница закрыта','Private page')}</section>}
    </>}
  </section>
}

function Pending({item,t,run,refresh,setNotice}){
  const {kind,id,mid,title,detail,role,relationship}=item
  const labels={access:t('Доступ','Access'),memory:t('Воспоминание','Memory'),family:t('Родство','Family link'),transfer:t('Передача владения','Ownership transfer')}
  function decide(yes){
    if(kind==='transfer'&&yes&&!window.confirm(t('Принять владение страницей?','Accept ownership?')))return
    run(async()=>{
      const decision=yes?'accept':'reject'
      if(kind==='access')await (yes?accessAPI.approveRequest:accessAPI.rejectRequest)(mid,id)
      if(kind==='memory')await (yes?memorialsAPI.approveMemory:memorialsAPI.rejectMemory)(mid,id)
      if(kind==='family')await familyAPI.respondRequest(id,{decision})
      if(kind==='transfer')await accessAPI.respondTransfer(id,{decision})
      await refresh()
      setNotice(t('Решение сохранено','Decision saved'))
    })
  }
  return <section>
    <strong>{labels[kind]} · {title}</strong>
    {role&&<p>{t('Запрошено','Requested')} · {t(...permission[role])}</p>}
    {relationship&&<p>{title} — {relation[relationship]?t(...relation[relationship]):relationship} {t('для','of')}</p>}
    <blockquote>{detail}</blockquote>
    <button className="primary" onClick={()=>decide(true)}>{kind==='memory'?t('Опубликовать','Publish'):kind==='transfer'?t('Принять владение','Accept ownership'):t('Подтвердить','Approve')}</button>
    <button onClick={()=>decide(false)}>{t('Отклонить','Reject')}</button>
  </section>
}

function Inbox({requests,others,...props}){
  const {t}=props
  const [params]=useSearchParams()
  const focus=params.get('focus')
  const [incoming,choose]=useState(true)
  const sent=others.filter(i=>!i.incoming)
  others=others.filter(i=>i.incoming)
  const first=r=>focus===(r.kind||'kin')+'-'+r.id
  const target=others.find(first)
  const proposal=requests.find(r=>r.status==='pending'&&first(r))
  others=others.filter(i=>!first(i))
  const pending=requests.filter(r=>!first(r)).filter(r=>r.status==='pending')
  const history=requests.filter(r=>r.status!=='pending'&&r.incoming===incoming)
  return <>
    <div className="hub-tools">
      <button aria-pressed={incoming} onClick={()=>choose(true)}>{t('Входящие','Incoming')}</button>
      <button aria-pressed={!incoming} onClick={()=>choose(false)}>{t('Отправленные','Sent')}</button>
      <button onClick={()=>props.run(props.refresh)}>{t('Обновить','Refresh')}</button>
    </div>
    {incoming&&target&&<Pending key={focus} item={target} {...props}/>}
    {incoming&&proposal&&<Review key={focus} r={proposal} {...props}/>}
    {!pending.some(r=>r.incoming===incoming)&&!(incoming?(others.length||target||proposal):sent.length)&&<p>{t('Заявок пока нет','No requests yet')}</p>}
    {incoming?others.map(item=><Pending key={item.kind+item.id} item={item} {...props}/>):sent.map(item=>
      <section key={item.kind+item.id}><strong>{item.title}</strong>
        <p>{{access:t('Доступ','Access'),memory:t('Воспоминание','Memory'),family:t('Родство','Family link'),transfer:t('Передача владения','Ownership transfer')}[item.kind]} · {t('Ожидает ответа','Pending')}</p>
        <blockquote>{item.detail}</blockquote>
      </section>)}
    {pending.filter(r=>r.incoming===incoming).map(r=><Review key={r.id} r={r} {...props}/>)}
    {history.length>0&&<h2>{t('История запросов из поиска','Discovery history')}</h2>}
    {history.map(r=><Review key={r.id} r={r} {...props}/>)}
  </>
}

function Review({t,r,run,refresh,setNotice}){
  const [link,setLink]=useState(false)
  const [role,setRole]=useState('')
  const url='/kin/requests/'+r.id
  const act=(action,body)=>run(async()=>{
    if(action) await api.post(url+'/'+action,body)
    else await api.delete(url)
    await refresh();setNotice(t('Изменения сохранены','Saved'))
  })
  const pending=r.status==='pending'
  return <section>
    <strong>{r.incoming?r.sender+' · ':''}{r.target.name}</strong>
    {r.source&&<p>{r.target.name} — {t(...relation[r.relationship_type]).toLowerCase()} {t('для','of')} «{r.source.name}»</p>}
    {r.role&&<p>{t('Запрошено','Requested')} · {t(...permission[r.role])}</p>}
    {r.message&&<blockquote>{r.message}</blockquote>}
    {pending&&r.incoming?<>
      {r.source&&<label className="kin-check"><input type="checkbox" checked={link} onChange={e=>setLink(e.target.checked)}/>{t('Подтвердить родство и показать имена в обоих деревьях','Confirm relationship and show names in both trees')}</label>}
      {r.role&&<label>{t('Дать доступ','Grant access')}<select value={role} onChange={e=>setRole(e.target.value)}>
        <option value="">{t('Без доступа','No access')}</option>{choices(r.role==='editor'?permission:{viewer:permission.viewer},t)}</select></label>}
      <button className="primary" disabled={!link&&!role} onClick={()=>act('respond',{link,role:role||null})}>{t('Подтвердить выбранное','Approve selection')}</button>
      <button onClick={()=>act('respond',{})}>{t('Отклонить','Reject')}</button>
      <button onClick={()=>act('respond',{block:true})}>{t('Отклонить и заблокировать','Reject and block')}</button>
    </>:<>
      <p>{({pending:t('Ожидает ответа','Pending'),cancelled:t('Отменена','Cancelled'),rejected:t('Отклонена','Rejected'),accepted:t('Подтверждена','Approved')})[r.status]}
        {r.linked?' · '+t('Родство','Relationship'):''}{r.granted?' · '+t(...permission[r.granted]):''}</p>
      {r.blocked&&<button onClick={()=>act('unblock',{})}>{t('Разблокировать','Unblock')}</button>}
      {pending&&<button onClick={()=>act('')}>{t('Отменить заявку','Cancel request')}</button>}
      {r.linked&&!r.can_open&&!r.awaiting_access&&<button onClick={()=>run(async()=>{
        await api.post('/kin/requests',{target_id:r.incoming?r.source.id:r.target.id,role:'viewer'})
        await refresh();setNotice(t('Заявка отправлена. Статус можно проверить в уведомлениях.','Request sent. Check the status under notifications.'))
      })}>{t('Запросить просмотр','Request viewing access')}</button>}
      {r.linked&&<button onClick={()=>{if(window.confirm(t('Разорвать связь? Права доступа сохранятся.','Unlink? Access permissions remain unchanged.')))act('')}}>{t('Разорвать связь','Unlink')}</button>}
      {r.incoming&&r.source&&r.can_open&&<Link to={'/memorials/'+r.source.id}>{r.source.name} →</Link>}
      {(r.incoming||r.can_open)&&<Link to={'/memorials/'+r.target.id}>{r.target.name} →</Link>}
    </>}
  </section>
}
