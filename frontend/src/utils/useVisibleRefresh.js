import { useEffect, useRef } from 'react'

// Revalidate visible screens on return, reconnection and during long sessions.
// Keep the timer independent of render frequency and coalesce focus + visibility.
export function useVisibleRefresh(refresh, enabled = true, interval = 30000) {
  const callback = useRef(refresh)
  useEffect(() => { callback.current = refresh }, [refresh])
  useEffect(() => {
    if (!enabled) return
    let pending
    const run = () => {
      if (!document.hidden && navigator.onLine !== false) callback.current()
    }
    const resume = () => {
      clearTimeout(pending)
      pending = setTimeout(run, 100)
    }
    const timer = setInterval(run, interval)
    window.addEventListener('focus', resume)
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      clearTimeout(pending)
      clearInterval(timer)
      window.removeEventListener('focus', resume)
      window.removeEventListener('online', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [enabled, interval])
}
