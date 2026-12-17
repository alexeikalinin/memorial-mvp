import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { authAPI } from '../api/client'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [isLoading, setIsLoading] = useState(true)

  const [sessionUnavailable, setSessionUnavailable] = useState(false)

  useEffect(() => {
    const token = localStorage.getItem('authToken')
    if (!token) {
      setIsLoading(false)
      return
    }
    let active = true
    const current = () => active && localStorage.getItem('authToken') === token
    authAPI.me()
      .then(res => { if (current()) setUser(res.data) })
      .catch(error => {
        if (!current()) return
        if (error.response?.status === 401) localStorage.removeItem('authToken')
        else setSessionUnavailable(true)
      })
      .finally(() => { if (active) setIsLoading(false) })
    return () => { active = false }
  }, [])

  const login = useCallback(async (email, password) => {
    const res = await authAPI.login({ email, password })
    localStorage.setItem('authToken', res.data.access_token)
    setSessionUnavailable(false)
    setUser(res.data.user)
    return res.data
  }, [])

  const logout = useCallback(() => {
    localStorage.removeItem('authToken')
    setSessionUnavailable(false)
    setUser(null)
  }, [])

  // Используется после Google OAuth callback: токен уже в localStorage, профиль передаётся напрямую
  const setUserFromToken = useCallback((userData) => {
    setSessionUnavailable(false)
    setUser(userData)
  }, [])

  return (
    <AuthContext.Provider value={{ user, isLoading, sessionUnavailable, login, logout, setUserFromToken }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
