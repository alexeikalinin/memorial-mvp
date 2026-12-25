import {Bell} from './Hub'
import DeleteAccount from './DeleteAccount'
import CreateMemorialTutorial from './CreateMemorialTutorial'
import GoogleAuthButton from './GoogleAuthButton'
import YandexAuthButton from './YandexAuthButton'
import apiClient from '../api/client'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useLanguage, SHOW_EN_LANGUAGE_OPTION } from '../contexts/LanguageContext'
import VerificationBanner from './VerificationBanner'
import BrandVisual from './BrandVisual'
import './Layout.css'

function Layout({ children }) {
  const [deleting,setDeleting]=useState(false)
  const [cinema, setCinema] = useState(false)
  const [exportBusy, setExportBusy] = useState(false)
  const [exportError, setExportError] = useState('')
  const downloadArchive = async () => {
    setExportBusy(true); setExportError('')
    try {
      const manifest = await apiClient.get('/account/export/manifest')
      const chats = {}
      for (const id of manifest.data.memorial_ids || []) {
        try {
          const history = JSON.parse(localStorage.getItem(`chat_${id}`) || '[]')
          if (Array.isArray(history)) chats[String(id)] = history
        } catch { /* Corrupt local history does not prevent the server archive. */ }
      }
      const { data } = await apiClient.post('/account/export', { chats }, { responseType: 'blob', timeout: 0 })
      const url = URL.createObjectURL(data)
      const link = document.createElement('a'); link.href = url; link.download = 'vspomin-archive.zip'; link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch { setExportError(lang === 'en' ? 'Could not export the full archive. Please retry.' : 'Не удалось выгрузить полный архив. Попробуйте ещё раз.') }
    finally { setExportBusy(false) }
  }
  const [scrolled, setScrolled] = useState(false)
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const { lang, setLang, t } = useLanguage()

  useEffect(() => {
    const handler = () => setScrolled(window.scrollY > 8)
    window.addEventListener('scroll', handler, { passive: true })
    return () => window.removeEventListener('scroll', handler)
  }, [])

  const account = useRef(null)
  useEffect(() => {
    const menu = account.current
    if (!menu) return
    menu.open = false
    const dismiss = event => {
      if (!menu.open) return
      if (event.key === 'Escape') {
        menu.open = false
        menu.querySelector('summary').focus()
      } else if (!event.key && !menu.contains(event.target)) menu.open = false
    }
    document.addEventListener('keydown', dismiss)
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('keydown', dismiss)
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  }, [location.pathname, user?.id])

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  return (
    <div className="layout">
      <header className={`header${scrolled ? ' scrolled' : ''}`}>
        <div className="container">
          <Link to="/" className="logo" aria-label="vspomin.ai">
            <BrandVisual className="header-brand" tone="dark" />
          </Link>
          <nav className="nav">
            <Link to="/">{t('nav.home')}</Link>
            <Link to="/memorials/new" className="nav-cta" aria-label={t('nav.create')}>
              <span className="create-full">{t('nav.create')}</span>
              <span className="create-short">{lang === 'en' ? '+ Create' : '+ Создать'}</span>
            </Link>
            {SHOW_EN_LANGUAGE_OPTION && <div className="lang-toggle">
                  <button
                    type="button"
                    className={`lang-btn${lang === 'ru' ? ' lang-btn--active' : ''}`}
                    onClick={() => setLang('ru')}
                  >RU</button>
                  <span className="lang-sep">|</span>
                  <button
                    type="button"
                    className={`lang-btn${lang === 'en' ? ' lang-btn--active' : ''}`}
                    onClick={() => setLang('en')}
                  >EN</button>
            </div>}
            {user&&<Bell key={user.id}/>}
            {user ? (
              <details ref={account} className="account-menu">
                <summary>{lang === 'en' ? 'Profile' : 'Профиль'}</summary>
                <div className="nav-auth">
                <button type="button" className="nav-logout" onClick={() => {
                  account.current.open = false
                  setCinema(true)
                }}>{lang === 'en' ? 'Family cinema' : 'Семейное кино'}</button>
                <Link to="/kin?tab=requests" onClick={()=>{account.current.open=false}}>{lang==='en'?'Request center':'Центр обращений'}</Link>
                <Link to="/kin" onClick={()=>{account.current.open=false}}>{lang==='en'?'Find a memorial':'Найти мемориал'}</Link>
                <GoogleAuthButton link from={location.pathname + location.search} />
                <YandexAuthButton link from={location.pathname + location.search} />
                <button type="button" className="nav-logout" disabled={exportBusy} onClick={downloadArchive}>{exportBusy ? (lang === 'en' ? 'Preparing archive…' : 'Подготовка архива…') : (lang === 'en' ? 'Download archive' : 'Скачать архив')}</button>
                <button className="nav-logout" type="button" onClick={()=>{account.current.open=false;setDeleting(true)}}>{lang==='en'?'Delete account':'Удалить аккаунт'}</button>
                <span className="nav-user" title={user.email || user.username}>
                  {user.email || user.username}
                </span>
                <button type="button" className="nav-logout" data-testid="logout-btn" onClick={handleLogout}>
                  {t('nav.logout')}
                </button>
                </div>
              </details>
            ) : null}
          </nav>
        </div>
      </header>
      {user&&deleting&&<DeleteAccount user={user} en={lang==="en"} onClose={()=>setDeleting(false)} onDeleted={()=>{setDeleting(false);handleLogout()}}/>}
      {user && cinema && <CreateMemorialTutorial replay onClose={() => setCinema(false)} />}
      <VerificationBanner />
      {exportError && <p role="alert">{exportError}</p>}
      <main className="main">
        {children}
      </main>
      <footer className="footer">
        <div className="container">
          <p>{t('nav.footer')}</p>
          <span className="footer-flame">🕯</span>
        </div>
      </footer>
    </div>
  )
}

export default Layout
