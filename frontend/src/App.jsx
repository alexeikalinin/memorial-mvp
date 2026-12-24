import {KinEntry} from './pages/Kin'
import OAuthCallback from './pages/OAuthCallback'
import GoogleWebAuthStart from './pages/GoogleWebAuthStart'
import YandexAuthCallback from './pages/YandexAuthCallback'
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import { LanguageProvider } from './contexts/LanguageContext'
import Layout from './components/Layout'
import ProtectedRoute from './components/ProtectedRoute'
import ErrorBoundary from './components/ErrorBoundary'
import { AuthProvider } from './context/AuthContext'
import PricingPage from './pages/PricingPage'
import Home from './pages/Home'
import MemorialCreate from './pages/MemorialCreate'
import MemorialDetail from './pages/MemorialDetail'
import MemorialPublic from './pages/MemorialPublic'
import ContributePage from './pages/ContributePage'
import LoginPage from './pages/LoginPage'
import RegisterPage from './pages/RegisterPage'
import GoogleAuthCallback from './pages/GoogleAuthCallback'
import ForgotPasswordPage from './pages/ForgotPasswordPage'
import ResetPasswordPage from './pages/ResetPasswordPage'
import VerifyEmailPage from './pages/VerifyEmailPage'
import NotFoundPage from './pages/NotFoundPage'

function App() {
  const base =
    import.meta.env.BASE_URL === '/' ? undefined : import.meta.env.BASE_URL.replace(/\/$/, '')
  return (
    <ErrorBoundary>
    <LanguageProvider>
    <AuthProvider>
      <Router
        basename={base}
        future={{
          v7_startTransition: true,
          v7_relativeSplatPath: true,
        }}
      >
        <Layout>
          <Routes>
            {/* Публичные маршруты */}
            <Route path="/kin" element={<KinEntry />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/auth/google/start" element={<GoogleWebAuthStart />} />
            <Route path="/auth/google/callback" element={<OAuthCallback provider="google" />} />
            <Route path="/auth/yandex/callback" element={<YandexAuthCallback />} />
            <Route path="/auth/callback" element={<GoogleAuthCallback />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/m/:id" element={<MemorialPublic />} />
            <Route path="/demo" element={<Navigate replace to="/" />} />
            <Route path="/contribute/:token" element={<ContributePage />} />

            {/* Защищённые маршруты */}
            <Route element={<ProtectedRoute />}>
              <Route path="/pricing" element={<PricingPage />} />
              <Route path="/" element={<Home />} />
              <Route path="/memorials/new" element={<MemorialCreate />} />
              <Route path="/memorials/:id" element={<MemorialDetail />} />
            </Route>

            {/* 404 — must be last */}
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Layout>
      </Router>
    </AuthProvider>
    </LanguageProvider>
    </ErrorBoundary>
  )
}

export default App

