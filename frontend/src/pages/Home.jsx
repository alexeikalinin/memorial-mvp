import { useVisibleRefresh } from '../utils/useVisibleRefresh'
import {Kin} from './Kin'
import {memorialName,matchesMemorial} from '../utils/memorialName'
import BrandVisual from '../components/BrandVisual'
import { useState, useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import api, { memorialsAPI } from '../api/client'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../contexts/LanguageContext'
import ApiMediaImage from '../components/ApiMediaImage'
import CreateMemorialHeroButton from '../components/CreateMemorialHeroButton'
import CreateMemorialTutorial from '../components/CreateMemorialTutorial'
import { isDeceasedMemorial } from '../utils/memorialStatus'
import './Home.css'

async function waitForHeroFonts() {
  if (typeof document === 'undefined' || !document.fonts?.load) {
    return
  }
  const loads = [
    document.fonts.load("300 4rem 'Cormorant Garamond'"),
    document.fonts.load("italic 400 4rem 'Cormorant Garamond'"),
    document.fonts.load("400 1.1rem 'Inter'"),
    document.fonts.load("500 1.1rem 'Inter'"),
    document.fonts.load("600 0.75rem 'Inter'"),
  ]
  const timeout = new Promise((resolve) => {
    setTimeout(resolve, 3200)
  })
  try {
    await Promise.race([Promise.all(loads), timeout])
  } catch {
    /* ignore */
  }
}

function Home() {
  const { user } = useAuth()
  const [memorials, setMemorials] = useState([])
  const location=useLocation()
  const navigate=useNavigate()
  const params=new URLSearchParams(location.search)
  const publicScope=params.get('scope')==='public'
  const [search,setSearch]=useState(()=>location.hash.slice(1)||params.get('q')||location.state?.directoryQuery||'')
  const remember=()=> {
    const directoryQuery=/^(?:VSP-|https?:)/i.test(search.trim())?'':search
    if (location.state?.directoryQuery!==directoryQuery || location.state?.openDirect) {
      navigate(location.pathname+location.search,{replace:true,state:{directoryQuery}})
    }
  }
  const switchScope=next=>navigate(next?'/?scope=public':'/',{replace:true,state:{
    directoryQuery:/^(?:VSP-|https?:)/i.test(search.trim())?'':search,
    openDirect:next&&/^(?:VSP-|https?:|#?\d+$)/i.test(search.trim()),
  }})
  const [loadFailed, setLoadFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [loading, setLoading] = useState(true)
  const [heroFontsReady, setHeroFontsReady] = useState(false)
  const [showTutorial, setShowTutorial] = useState(false)
  const { t, lang } = useLanguage()
  const [view, setView] = useState(() => {
    try {
      const saved = localStorage.getItem('memorialDirectoryView')
      if (['grid', 'list', 'album', 'evening'].includes(saved)) return saved
    } catch { /* Storage is optional. */ }
    return 'album'
  })

  useEffect(() => {
    let cancelled = false
    waitForHeroFonts().then(() => {
      if (!cancelled) setHeroFontsReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const [revision, refresh] = useState(0)
  useVisibleRefresh(() => refresh(value => value + 1), !publicScope && !loading && !!user?.id)

  useEffect(() => {
    setMemorials([])
    setLoadFailed(false)
    setLoading(true)
  }, [lang, retry, user?.id])

  useEffect(() => {
    let active = true
    memorialsAPI
      .list(lang, true)
      .then(({data}) => {
        if (active) {
          setMemorials(Array.isArray(data) ? data : [])
          setLoadFailed(false)
        }
      })
      .catch(() => { if (active) setLoadFailed(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [lang, retry, user?.id, revision])

  const nonDemoMemorials = memorials.filter((m) => !m.is_demo_seed && m.current_user_role !== null)
  const isFirstTimeUser = !publicScope && !params.has('profile') && !loading && !loadFailed && nonDemoMemorials.length === 0

  const directHome = !location.search && !location.hash && !search && !location.state?.directoryQuery
  useEffect(() => {
    if (!user?.id || !isFirstTimeUser || !directHome || user.intro_seen ||
        user.is_admin || user.is_service_owner || user.is_demo) return
    try {
      if (sessionStorage.getItem(`album-guide:${user.id}`)) return
    } catch { /* Optional browser storage. */ }
    let active = true
    // A language filter can hide an existing page. Check all memberships before opening.
    Promise.all([memorialsAPI.list(null, true), api.get('/hub/favorites')])
      .then(([pages, saved]) => {
        if (active && pages.data?.length === 0 && saved.data?.length === 0) setShowTutorial(true)
      })
      .catch(() => { /* A failed request does not imply a new account. */ })
    return () => { active = false }
  }, [directHome, isFirstTimeUser, user])

  const ru = lang !== 'en'
  const views = [
    ['grid', ru ? 'Карточки' : 'Cards'],
    ['list', ru ? 'Список' : 'List'],
    ['album', ru ? 'Портреты' : 'Portraits'],
    ['evening', ru ? 'Вечер' : 'Evening'],
  ]

  const [group,choose]=useState('all')
  const [favorites,save]=useState([])
  useEffect(() => { save([]) }, [user?.id, group])
  useEffect(() => {
    if (group !== 'saved' || !user?.id || publicScope) return
    let current = true
    api.get('/hub/favorites').then(({data}) => {
      if (current) save(data)
    }).catch(() => { if (current) save(null) })
    return () => { current = false }
  }, [user?.id, group, publicScope, revision, retry])
  const directory=group==='saved'?favorites||[]:nonDemoMemorials.filter(m=>group==='all'||(group==='mine')===(m.current_user_role==='owner'))
  const visibleMemorials = directory.filter(m => matchesMemorial(m, search))
  const renderMemorialCard = (memorial, i) => {
    const name = memorialName(memorial)
    const initials = memorial.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('')
    const fallback = <span className="directory-initials">{initials}</span>
    const birth = memorial.birth_year || memorial.birth_date?.slice(0, 4)
    const death = memorial.death_year || memorial.death_date?.slice(0, 4)
    const years = !birth && death ? (ru ? 'Ум. ' : 'Died ') + death : [birth, death].filter(Boolean).join(' — ')
    const memories = ru ? 'Воспоминания' : 'Memories'
    return (
      <article key={memorial.id} className="memorial-card">
        <Link to={`/memorials/${memorial.id}`} className="memorial-card-link">
          <span className="directory-portrait" aria-hidden="true">
            {memorial.cover_photo_url || memorial.cover_photo_id ? (
              <ApiMediaImage
                portrait={{ memorialId: memorial.id, kind: 'cover', version: memorial.updated_at }}
                mediaId={memorial.cover_photo_id}
                thumbnail={memorial.cover_photo_url ? null : 'small'}
                alt="" className="directory-photo" loading={i < 6 ? 'eager' : 'lazy'}
                eager={i < 6} fallback={fallback}
              />
            ) : fallback}
          </span>
          <div className="directory-info">
            <h3>{name}</h3>
            <div className="directory-meta">
              {isDeceasedMemorial(memorial) && <svg viewBox="0 0 16 22" width="12" height="17" role="img" aria-label={t('home.memorial_candle_title')}>
                <path fill="currentColor" d="M8 0C8 3 4 5 5 8a3.3 3.3 0 0 0 6-1C11 4 9 3 8 0Z"/>
                <path stroke="currentColor" fill="none" strokeWidth="1.5" d="M5 20v-9h6v9M2 20h12"/>
              </svg>}
              {years && <span>{years}</span>}
              {memorial.media_count > 0 && <span className="directory-files">
                <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m4 18 5-4 3 2 4-5 5 6"/></svg>
                <span className="directory-sr">{ru ? 'Файлы' : 'Files'}</span>{memorial.media_count}
              </span>}
            </div>
          </div>
        </Link>
        <Link to={`/memorials/${memorial.id}?tab=memories`} className="directory-book"
          title={memories} aria-label={`${memories} · ${name} · ${memorial.memories_count || 0}`}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1Zm0 0v14"/>
          </svg>
          {memorial.memories_count > 0 && memorial.memories_count}
        </Link>
      </article>
    )
  }

  return (
    <div className="home">
      {isFirstTimeUser && <section className="hero">
        <div className="hero-inner">
          <div className={`hero-text${heroFontsReady ? ' hero-text--fonts-ready' : ''}`}>
            <div className="hero-brand" aria-label="vspomin.ai">
              <BrandVisual className="hero-brand-lockup" />
            </div>
            <h1 className="hero-tagline">
              <span>{t('home.tagline_plain')}</span><br />
              <em>{t('home.tagline_em')}</em>
            </h1>
            <p className="hero-subtitle">{t('home.subtitle')}</p>
            <div className="hero-cta">
              <CreateMemorialHeroButton label={t('home.cta')} />
            </div>
          </div>

          <div className="hero-visual hero-album-scene">
            <img className="hero-album-image" src={`${import.meta.env.BASE_URL}preview-albums/album-1.png`} alt={lang === 'ru' ? 'Семейные фотографии на примере мемориала' : 'Family memory album with fictional photographs'} />
            <BrandVisual kind="lantern" className="hero-album-lantern" />
            <div className="hero-album-caption">
              <blockquote>{lang === 'ru' ? '«Я всегда буду рядом' : '“I will always be close'}<br />{lang === 'ru' ? 'в ваших воспоминаниях»' : 'in your memories”'}</blockquote>
              <div className="hero-album-voice">{lang === 'ru' ? 'Его голос. Его история.' : 'His voice. His story.'}</div>
              <div className="hero-album-wave" aria-hidden="true">{[7,14,23,12,29,18,34,22,13,25,17,30,20,11,24,16,9,5].map((height, i) => <i key={i} style={{ height }} />)}</div>
            </div>
          </div>
        </div>

        <div className="hero-scroll-cue" aria-hidden="true">
          <div className="scroll-line" />
        </div>
      </section>}

      <div id="home-memorials-panel" className="home-content">
          <div className="section-header">
            <h2 className="section-title">{t('home.section_title')}</h2>
            {!publicScope && !loading && !loadFailed && nonDemoMemorials.length > 0 && (
              <span className="section-count">
                {visibleMemorials.length}
              </span>
            )}
            {!publicScope && !loading && !loadFailed && nonDemoMemorials.length > 1 && (
              <select className="directory-views" value={view} aria-label={ru ? 'Вид мемориалов' : 'Directory view'}
                onChange={event=>{
                  const next=event.target.value
                  setView(next)
                  try { localStorage.setItem('memorialDirectoryView', next) } catch { /* Private mode. */ }
                }}>
                {views.map(([key,title])=><option key={key} value={key}>{title}</option>)}
              </select>
            )}
          </div>

          <div className="directory-scope" role="group" aria-label={ru?'Где искать':'Search scope'}>
            <button type="button" aria-pressed={!publicScope} onClick={()=>switchScope(false)}>{ru?'Свои и доступные':'My memorials'}</button>
            <button type="button" aria-pressed={publicScope} onClick={()=>switchScope(true)}>{ru?'Публичные':'Public'}</button>
          </div>
          {publicScope?<Kin embedded searchText={search} onSearch={setSearch} onRemember={remember}/>:<>
          <label className="directory-search">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
              <input type="search" value={search} onBlur={remember} onChange={e => setSearch(e.target.value)}
                aria-label={ru ? 'Поиск по имени, девичьей фамилии или году' : 'Search by name, birth surname or year'}
                placeholder={ru ? 'Имя, фамилия, год, ссылка или код' : 'Name, year, link or code'}
                onKeyDown={e=>{
                  if(e.key==='Enter'&&/^(?:VSP-|https?:|#?\d+$)/i.test(search.trim()))switchScope(true)
                }}/>
            </label>
          <div className="hub-tools">{Object.entries({all:ru?'Все':'All',mine:ru?'Мои':'Mine',shared:ru?'Доступные':'Shared with me',saved:ru?'Избранное':'Saved'}).map(([key,title])=><button key={key} aria-pressed={group===key} onClick={()=>choose(key)}>{title}</button>)}</div>
          {!favorites&&<p role="alert">{ru?'Не удалось загрузить избранное':'Could not load favorites'}</p>}
          {/^(?:VSP-|https?:|#?\d+$)/i.test(search.trim())&&<button className="hub-pill" type="button" onClick={()=>switchScope(true)}>{ru?'Открыть по номеру, ссылке или коду':'Open by ID, link or code'}</button>}
          {!loading && !loadFailed && search.trim() && !visibleMemorials.length && <p role="status">{ru ? 'Ничего не найдено. Попробуйте выбрать «Публичные».' : 'No results. Try the Public tab.'}</p>}
          {loadFailed ? (
            <div role="alert">
              <p>{ru ? 'Не удалось загрузить семейные страницы. Попробуйте ещё раз.' : 'Family pages could not be loaded. Please try again.'}</p>
              <button className="btn btn-primary" onClick={() => setRetry(n => n + 1)}>{ru ? 'Повторить' : 'Try again'}</button>
            </div>
          ) : loading ? (
            <div className="loading" />
          ) : (
            <>
              <div className="memorials-grid" data-view={nonDemoMemorials.length > 1 ? view : 'grid'}>
                {group!=='all'&&!directory.length?<p>{ru?'Здесь пока нет мемориалов':'No pages yet'}</p>:group==='saved'?visibleMemorials.map(m=><Link className="hub-pill" key={m.id} to={'/memorials/'+m.id}>★ {m.name}</Link>):nonDemoMemorials.length === 0 ? (
                  <div className="home-empty">
                    <div className="home-empty-icon">🕯</div>
                    <p>{t('home.empty')}</p>
                    <Link
                      to="/memorials/new"
                      className="btn btn-primary"
                    >
                      {t('home.create_first')}
                    </Link>
                  </div>
                ) : (
                  visibleMemorials.map(renderMemorialCard)
                )}
              </div>

            </>
          )}
        </>}
        <div className="directory-pricing"><Link to="/pricing">{ru ? 'Тарифы и возможности' : 'Plans and features'}</Link></div>
      </div>

      {isFirstTimeUser && directHome && showTutorial && (
        <CreateMemorialTutorial onClose={() => setShowTutorial(false)} />
      )}
    </div>
  )
}

export default Home
