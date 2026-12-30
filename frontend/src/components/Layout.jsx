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

  const en = lang === 'en'
  const [preferences,setPreferences]=useState(false)
  const account = useRef(null)
  const accountGroup = useRef(null)
  useEffect(() => {
    const menu = account.current
    if (!menu) return
    const openAccount=new URLSearchParams(location.search).get('profile')==='account'
    menu.open = openAccount
    accountGroup.current.open = openAccount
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
  }, [location.pathname, location.search, user?.id])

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
            {user&&<Bell key={user.id} preferences={preferences} onPreferencesClose={()=>setPreferences(false)}/>}
            {user ? (
              <details ref={account} className="account-menu">
                <summary>{lang === 'en' ? 'Profile' : 'Профиль'}</summary>
                <div className="nav-auth">
                <span className="nav-user">{user.full_name || user.username}</span>
                <details className="profile-group" ref={accountGroup}>
                  <summary>{en?'Account and data':'Аккаунт и данные'}</summary>
                  <div className="profile-group-body">
                    <span>{user.email}</span>
                    <Link to="/forgot-password">{en?'Reset password':'Сменить пароль'}</Link>
                    <Link to="/pricing">{en?'Plan and limits':'Тариф и лимиты'}</Link>
                <GoogleAuthButton link from={location.pathname + location.search} />
                <YandexAuthButton link from={location.pathname + location.search} />
                <button type="button" className="nav-logout" disabled={exportBusy} onClick={downloadArchive}>{exportBusy ? (lang === 'en' ? 'Preparing archive…' : 'Подготовка архива…') : (lang === 'en' ? 'Download archive' : 'Скачать архив')}</button>
                <button className="nav-logout account-danger" type="button" onClick={()=>{account.current.open=false;setDeleting(true)}}>{lang==='en'?'Delete account':'Удалить аккаунт'}</button>
                  </div>
                </details>
                <button className="profile-preferences" type="button" onClick={()=>{
                  account.current.open=false
                  setPreferences(true)
                }}>{en?'Notifications and dates':'Уведомления и даты'}</button>
                <details className="profile-group">
                  <summary>{en?'Help':'Помощь'}</summary>
                  <div className="profile-group-body">
                    <p>{en?'Use Memorials to find a page or add one of your own. The bell shows requests and updates.':'В разделе «Мемориалы» можно найти человека или создать страницу. Заявки и новости собраны под колокольчиком.'}</p>
                    <p>{en?'To invite someone, open the memorial and choose Share. A link to a private page does not grant access.':'Чтобы пригласить близких, откройте мемориал и нажмите «Поделиться». Ссылка на закрытую страницу сама по себе не даёт доступа.'}</p>
                    <button type="button" className="nav-logout" onClick={()=>{
                      account.current.open=false
                      setCinema(true)
                    }}>{en?'Family cinema':'Семейное кино'}</button>
                  </div>
                </details>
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
