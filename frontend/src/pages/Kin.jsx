import {useEffect, useState} from 'react'
import {Link, Navigate, useLocation, useSearchParams} from 'react-router-dom'
import api, {memorialsAPI, familyAPI} from '../api/client'
import {useLanguage} from '../contexts/LanguageContext'
import {useAuth} from '../context/AuthContext'
import './Kin.css'

const relation = {sibling:['Брат или сестра','Sibling'],parent:['Родитель','Parent'],child:['Сын или дочь','Child'],spouse:['Супруг или супруга','Spouse']}
const permission = {viewer:['Просмотр','View'],editor:['Редактирование','Edit']}
const modes = {
  private:['Закрытая · только по приглашению','Private · invitation only'],
  code:['По коду · имя и форма заявки','By code · name and request form'],
  search:['В поиске · имя, прежняя фамилия, годы жизни и город','Searchable · name, former surname, years and town'],
  public:['Публичная · материалы открыты всем','Public · anyone can view content']
}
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
  return <Kin key={user.id}/>
}

export function KinShortcut(){
  const {lang}=useLanguage()
  const [count,setCount]=useState(0)
  useEffect(()=>{
    api.get('/kin/requests').then(({data})=>setCount(data.filter(r=>r.incoming&&r.status==='pending').length)).catch(()=>{})
  },[])
  return <div className="kin-shortcut"><Link className="btn btn-secondary" to="/kin">{lang==='en'?'Find a memorial':'Найти мемориал'}</Link>
    {count>0 && <Link to="/kin?tab=requests">{lang==='en'?'Incoming requests':'Входящие заявки'} · {count}</Link>}</div>
}

function Kin(){
  const {lang}=useLanguage()
  const t=(ru,en)=>lang==='en'?en:ru
  const [params]=useSearchParams()
  const [tab,setTab]=useState(params.get('tab')||'find')
  const [pages,setPages]=useState([])
  const [source,setSource]=useState(params.get('source')||'')
  const [requests,setRequests]=useState([])
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const [error,setError]=useState('')
  const refresh=()=>api.get('/kin/requests').then(r=>setRequests(r.data))
  useEffect(()=>{
    Promise.all([refresh(),memorialsAPI.list(null,true).then(({data})=>{
      const mine=data.filter(m=>m.current_user_role==='owner')
      setPages(mine)
      setSource(s=>mine.some(m=>String(m.id)===s)?s:String(mine[0]?.id||''))
    })]).catch(()=>setError(t('Не удалось загрузить страницы','Could not load pages')))
  },[])
  async function run(work){
    if(busy)return
    setBusy(true);setError('');setNotice('')
    try{await work()}catch(e){
      const reason=e.response?.data?.detail
      window.scrollTo(0,0)
      setError(typeof reason==='string'?reason:t('Не удалось выполнить действие. Попробуйте ещё раз.','Could not complete this action. Please retry.'))
    }finally{setBusy(false)}
  }
  const tabs={find:t('Найти','Find'),requests:t('Заявки','Requests'),settings:t('Видимость','Visibility')}
  const count=requests.filter(r=>r.incoming&&r.status==='pending').length
  const selectPage=pages.length>0 && <label>{t('Мой мемориал','My memorial')}
    <select value={source} onChange={e=>{setSource(e.target.value);setNotice('');setError('')}}>
      {pages.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
    </select></label>
  const props={t,source,selectPage,run,refresh,setTab,setNotice,setError}
  return <main className="kin">
    <Link to={source?'/memorials/'+source+'?tab=family':'/'}>← {source?t('Семейное дерево','Family tree'):t('Мои страницы','My pages')}</Link>
    <h1>{t('Найти мемориал','Find a memorial')}</h1>
    <nav>{Object.entries(tabs).map(([key,title])=><button key={key} disabled={busy} aria-pressed={tab===key}
      onClick={()=>{setNotice('');setError('');setTab(key)}}>{title}{key==='requests'&&count?' · '+count:''}</button>)}</nav>
    {notice&&<p role="status">{notice}</p>}
    {error&&<p role="alert">{error}</p>}
    <fieldset disabled={busy}>
      {tab==='find'?<Find {...props}/>:tab==='settings'?<Visibility {...props} key={source}/>:
        <Inbox {...props} requests={requests}/>}
    </fieldset>
  </main>
}

function Find({t,source,selectPage,run,refresh,setTab,setNotice}){
  const [params]=useSearchParams()
  const {hash}=useLocation()
  const [codeMode,setCodeMode]=useState(!!hash||params.has('code'))
  const [query,setQuery]=useState(hash.slice(1)||params.get('q')||'')
  const [years,setYears]=useState({})
  const [story,setStory]=useState('')
  const [writing,setWriting]=useState(false)
  const [town,setTown]=useState('')
  const [rows,setRows]=useState(null)
  const [person,setPerson]=useState(null)
  const [kind,setKind]=useState('')
  const [role,setRole]=useState('')
  const [message,setMessage]=useState('')
  const reset=()=>{setPerson(null);setRows(null);setNotice('')}
  function search(target){
    run(async()=>{
      reset()
      const {data}=codeMode?await api.post('/kin/resolve',{code:query.trim()}):
        await api.get('/kin/search',{params:{q:query.trim(),...years,town,target}})
      setRows(data)
      if(target&&data.length===1){setPerson(data[0]);setRole(data[0].owned||params.has("source")?"":"viewer")}
    })
  }
  useEffect(()=>{if(hash||params.get('q'))search(params.get('target')||undefined)},[])
  async function submit(){
    if(person.owned){
      await familyAPI.createRelationship(source,{related_memorial_id:person.id,relationship_type:kind,is_public:false})
      setNotice(t('Связь сохранена. Откройте семейное дерево.','Saved. Open the family tree.'))
      setPerson(null)
    }else{
      await api.post('/kin/requests',{target_id:person.id,source_id:kind?Number(source):null,relationship_type:kind||null,
        role:role||null,code:codeMode?query.trim():null,message})
      setNotice(t('Заявка отправлена','Request sent'))
      setTab('requests')
      await refresh()
    }
  }
  return <>
    {!person&&<section>
      <nav>{[t('По имени','By name'),t('По коду или ссылке','By code or link')].map((s,i)=><button key={s}
        aria-pressed={codeMode===!!i} onClick={()=>{if(codeMode!==!!i){setCodeMode(!!i);setQuery('');reset()}}}>{s}</button>)}</nav>
      <form onSubmit={e=>{e.preventDefault();search()}}>
        <label>{codeMode?t('Код или ссылка семьи','Family code or link'):t('Имя или фамилия, в том числе прежняя','Name or former surname')}
          <input required minLength={2} maxLength={codeMode?150:120} autoComplete="off" value={query}
            placeholder={codeMode?'VSP-XXXX-XXXX-XXXX-XXXX':t('Например, Анна Соколова','For example, Anna Smith')}
            onChange={e=>{setQuery(e.target.value);reset()}}/></label>
        {!codeMode&&<>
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
        </>}
        <button className="primary" disabled={query.trim().length<2}>{t('Найти мемориал','Search')}</button>
      </form>
    </section>}
    {rows && !person && <section>
      {!rows.length?<p>{t('Совпадений нет. Проверьте написание или попросите у семьи код.','No matches. Check spelling or ask the family for a code.')}</p>:
        rows.map(m=><button key={m.id} onClick={()=>{setPerson(m);setStory('');setWriting(false);window.scrollTo(0,0);setKind('');setRole('');setMessage('')}}>{summary(m)} ›</button>)}
      {source&&<Link to={'/memorials/'+source+'?tab=family'}>{t('Вернуться в дерево и добавить личную карточку','Return to your tree to add a private card')}</Link>}
    </section>}
    {person&&<section>
      <button onClick={()=>setPerson(null)}>← {t('К результатам','Results')}</button>
      <h2>{summary(person)}</h2>
      {(person.is_public||person.owned)&&<Link to={(person.owned?'/memorials/':'/m/')+person.id}>{t('Открыть страницу','Open page')}</Link>}
      {!person.owned&&!codeMode&&<>
        <button aria-expanded={writing} onClick={()=>setWriting(!writing)}>{t('Поделиться воспоминанием','Share a memory')}</button>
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
      {!writing&&<>
      {selectPage&&<p>{t('Выберите свой мемориал, только если хотите связать две страницы.','Choose your own memorial only if you want to link two pages.')}</p>}
      {selectPage}
      {source&&Number(source)!==person.id&&<label>{t('Кем приходится найденный человек выбранному родственнику?','How is this person related to the selected person?')}
        <select value={kind} onChange={e=>setKind(e.target.value)}><option value="">{t('Не связывать страницы','Do not link')}</option>{choices(relation,t)}</select></label>}
      {!person.owned&&<>
        <label>{t('Запросить доступ','Request access')}<select value={role} onChange={e=>setRole(e.target.value)}>
          <option value="">{t('Без доступа','No access')}</option>{choices({viewer:permission.viewer},t)}</select></label>
        <label>{t('Сообщение семье','Message to the family')}{kind?' *':''}<textarea required={!!kind} placeholder={t('Как вы связаны с этим человеком?','How do you know this person?')} maxLength={500} value={message} onChange={e=>setMessage(e.target.value)}/></label>
        <p>{t('Семья увидит ваше имя и сообщение. При запросе родства она также увидит имя на выбранной странице. Доступ к материалам подтверждается отдельно.','The family sees your name and message. Linking also shares the selected page name. Access to content requires separate approval.')}</p>
      </>}
      <button className="primary" disabled={(!person.owned&&kind&&!message.trim())||(!kind&&!role)||Number(source)===person.id} onClick={()=>run(submit)}>
        {person.owned?t('Связать страницы','Link pages'):t('Отправить заявку','Send request')}</button></>}
    </section>}
  </>
}

function Visibility({t,source,selectPage,run,setNotice,setError}){
  const [settings,set]=useState(null)
  const path='/kin/'+source+'/settings'
  useEffect(()=>{
    if(!source)return
    let active=true
    api.get(path).then(r=>{if(active)set(r.data)}).catch(()=>{if(active)setError(t('Настройки доступны владельцу страницы','Only the owner can change visibility'))})
    return ()=>{active=false}
  },[source])
  const save=rotate=>run(async()=>{
    const {data}=await api.put(path,{mode:settings.mode,town:settings.town,rotate})
    set(data);setNotice(t('Настройки сохранены','Settings saved'))
  })
  return <section>{selectPage||<Link to="/memorials/new">{t('Создать мемориал','Create a page')}</Link>}
    {settings&&<>
      <label>{t('Кто сможет найти страницу','Who can find this page')}
        <select value={settings.mode} onChange={e=>{set({...settings,mode:e.target.value});setNotice('')}}>{choices(modes,t)}</select></label>
      <label>{t('Город рождения','Birth town')}
        <input value={settings.town} maxLength={100} onChange={e=>set({...settings,town:e.target.value})}/></label>
      <p>{t('В поиске по имени участвуют страницы с датой ухода. Смена режима отменит ожидающие заявки из поиска.','Name search requires a date of death. Changing the mode cancels pending discovery requests.')}</p>
      <button className="primary" onClick={()=>save(false)}>{t('Сохранить видимость','Save visibility')}</button>
      {settings.mode==='code'&&settings.code&&<>
        <img src={settings.qr} alt="QR"/><strong>{settings.code}</strong>
        <p>{t('Код открывает форму заявки. При замене старый код и заявки по нему перестанут действовать.','A code opens the request form. Rotating it cancels pending requests and invalidates the old code.')}</p>
        <button onClick={()=>run(async()=>{await navigator.clipboard.writeText(settings.link);setNotice(t('Ссылка скопирована','Link copied'))})}>{t('Скопировать ссылку','Copy link')}</button>
        <button onClick={()=>{if(window.confirm(t('Заменить код и отменить ожидающие заявки?','Replace the code and cancel pending requests?')))save(true)}}>{t('Сменить код','Replace code')}</button>
      </>}
    </>}
  </section>
}

function Inbox({requests,...props}){
  const {t}=props
  return [true,false].map(incoming=><div key={String(incoming)}>
    <h2>{incoming?t('Входящие','Incoming'):t('Исходящие','Sent')}</h2>
    {!requests.some(r=>r.incoming===incoming)&&<p>{t('Заявок пока нет','No requests yet')}</p>}
    {requests.filter(r=>r.incoming===incoming).map(r=><Review key={r.id} r={r} {...props}/>)}
  </div>)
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
        await refresh();setNotice(t('Заявка отправлена','Request sent'))
      })}>{t('Запросить просмотр','Request viewing access')}</button>}
      {r.linked&&<button onClick={()=>{if(window.confirm(t('Разорвать связь? Права доступа сохранятся.','Unlink? Access permissions remain unchanged.')))act('')}}>{t('Разорвать связь','Unlink')}</button>}
      {r.incoming&&r.source&&r.can_open&&<Link to={'/memorials/'+r.source.id}>{r.source.name} →</Link>}
      {(r.incoming||r.can_open)&&<Link to={'/memorials/'+r.target.id}>{r.target.name} →</Link>}
    </>}
  </section>
}
