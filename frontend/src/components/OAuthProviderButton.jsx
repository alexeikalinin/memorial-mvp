import { useEffect, useState, useCallback, useRef } from 'react'
import googleIcon from './google-g.png'
import apiClient from '../api/client'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../contexts/LanguageContext'

export default function OAuthProviderButton({ provider, from = '/', link = false, autoStart = false }) {
  const { lang } = useLanguage()
  const en = lang === 'en'
  const name = provider === 'google' ? 'Google' : (en ? 'Yandex' : 'Яндекс')
  const { user } = useAuth()
  const autoStarted = useRef(false)
  // Interactive sign-in goes straight to /start, which checks provider availability.
  const needsStatus = link || autoStart
  const [enabled, setEnabled] = useState(false)
  const [connected, setConnected] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!needsStatus) return
    let active = true
    setEnabled(false)
    setConnected(false)
    apiClient.get(`/auth/${provider}/status`).then(({ data }) => {
      if (active) setEnabled(data.enabled)
    }).catch(() => {})
    if (link) apiClient.get(`/auth/${provider}/connection`).then(({ data }) => {
      if (active) setConnected(data.connected)
    }).catch(() => {})
    return () => { active = false }
  }, [needsStatus, link, provider, user?.id])

  const start = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      const bytes = crypto.getRandomValues(new Uint8Array(32))
      const encode = data => btoa(String.fromCharCode(...data)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
      const verifier = encode(bytes)
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
      sessionStorage.setItem(`${provider}Verifier`, verifier)
      sessionStorage.setItem('authReturn', from)
      const { data } = await apiClient.post(`/auth/${provider}/start`, {
        challenge: encode(new Uint8Array(hash)), link,
      }, { withCredentials: true })
      window.location.assign(data.url)
    } catch {
      setError(en ? `Could not start ${provider === 'google' ? 'Google' : 'Yandex'} sign-in. Please retry.` : `Не удалось начать вход через ${provider === 'google' ? 'Google' : 'Яндекс'}. Попробуйте ещё раз.`)
      setBusy(false)
    }
  }, [from, link, provider, en])

  useEffect(() => {
    if (enabled && autoStart && !autoStarted.current) {
      autoStarted.current = true
      start()
    }
  }, [enabled, autoStart, start])

  if (needsStatus && !enabled) return null
  if (connected) return <span className="nav-user">{en ? `${name} connected` : `${name} подключён`}</span>
  return (
    <>
      <button type="button" className={link ? 'nav-logout' : 'btn-google-auth'} onClick={start} disabled={busy}>
        {!link && (provider === 'google' ?
          <img src={googleIcon} width="22" height="22" alt="" /> :
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="12" fill="#fc3f1d" />
            <path fill="white" d="M16.2 19h-2.45V6.94h-1.18c-2.16 0-3.26 1.07-3.26 2.67 0 1.81.79 2.65 2.41 3.73l1.24.83L9.4 19H6.6l3.21-4.24c-1.97-1.4-3-2.7-3-5.02C6.81 6.83 8.82 5 12.55 5h3.65Z" />
          </svg>)}
        {busy ? (en ? 'Opening…' : 'Открываем…') : link ? (en ? `Connect ${name}` : `Подключить ${name}`) : (en ? `Continue with ${name}` : `Продолжить с ${name}${provider === 'yandex' ? ' ID' : ''}`)}
      </button>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </>
  )
}
