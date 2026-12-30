import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

import { useLanguage } from '../contexts/LanguageContext'

export default function ProtectedRoute() {
  const location=useLocation()
  const { lang } = useLanguage()
  const { user, isLoading, sessionUnavailable } = useAuth()

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '50vh' }}>
        <div className="loading-spinner" />
      </div>
    )
  }

  // Check localStorage too: login() sets the token synchronously before navigate(),
  // but React's setUser() batches and may not have flushed yet when this renders.
  const hasToken = !!localStorage.getItem('authToken')
  if (!user && !hasToken) {
    return <Navigate to="/login" replace state={location.pathname==='/' && new URLSearchParams(location.search).get('profile')==='account'
      ? {from:{pathname:'/?profile=account'}} : undefined} />
  }

  if (!user && sessionUnavailable) {
    return (
      <div role="alert" style={{ padding: '2rem', textAlign: 'center' }}>
        <p>{lang === 'en' ? 'We could not load your account. Please try again.' : 'Не удалось загрузить ваш профиль. Попробуйте ещё раз.'}</p>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>
          {lang === 'en' ? 'Try again' : 'Повторить'}
        </button>
      </div>
    )
  }
  return <Outlet />
}
