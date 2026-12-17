import { useState, useRef, useEffect, useCallback } from 'react'
import api from '../api/client'
import { recordingFile } from '../utils/audioRecording'

const empty = () => ({ title: '', content: '', event_date: '' })
const snapshot = (form, audio, review) => ({ form, audio, review })
const same = (a, b) => a.form === b.form && a.audio === b.audio && a.review === b.review

export default function useStoryDraft(id, visible, busy) {
  const path = '/memorials/' + id + '/draft'
  const [formData, setFormData] = useState(empty)
  const [audioBlob, setAudioBlob] = useState(null)
  const [review, setReview] = useState(false)
  const [status, setStatus] = useState('loading')
  const [version, setVersion] = useState('')
  const [retry, setRetry] = useState(0)
  const server = useRef(snapshot(formData, null, false))
  const revision = useRef('')
  const queue = useRef(Promise.resolve())
  const conflict = useRef(false)
  const epoch = useRef(0)
  const timer = useRef()
  const pending = useRef(false)
  const current = snapshot(formData, audioBlob, review)
  const dirty = !same(current, server.current)

  const install = useCallback((form, audio, reviewed, token) => {
    server.current = snapshot(form, audio, reviewed)
    revision.current = token
    conflict.current = false
    setVersion(token)
    setFormData(form)
    setAudioBlob(audio)
    setReview(reviewed)
    setStatus(token ? 'restored' : 'empty')
  }, [])

  const reload = useCallback(async () => {
    const attempt = ++epoch.current
    clearTimeout(timer.current)
    setStatus('loading')
    try {
      await queue.current
      const { data } = await api.get(path)
      if (attempt !== epoch.current) return
      if (!data) return install(empty(), null, false, '')
      if (!data.revision) throw new Error('Invalid draft')
      const audio = data.file_name ? (await api.get(path + '/audio', {
        params: { revision: data.revision }, responseType: 'blob',
      })).data : null
      if (attempt !== epoch.current) return
      install({ title: data.title, content: data.content, event_date: data.event_date }, audio, data.transcribed, data.revision)
    } catch {
      if (attempt === epoch.current) setStatus('loadError')
    }
  }, [path, install])

  useEffect(() => {
    if (visible && !busy && !dirty && !pending.current && !conflict.current) reload()
    // Re-read a clean draft when the user returns to this section.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reload])

  useEffect(() => () => { epoch.current++; clearTimeout(timer.current) }, [])

  const flush = useCallback((value) => {
    clearTimeout(timer.current)
    const attempt = epoch.current
    const task = queue.current.then(async () => {
      if (attempt !== epoch.current || conflict.current) throw new Error('Draft no longer current')
      if (same(server.current, value)) return revision.current
      pending.current = true
      setStatus('saving')
      const body = new FormData()
      Object.entries(value.form).forEach(([key, text]) => body.append(key, text))
      body.append('revision', revision.current)
      body.append('transcribed', String(value.review))
      if (value.audio !== server.current.audio) {
        if (value.audio) body.append('audio', recordingFile(value.audio))
        else body.append('remove_audio', 'true')
      }
      try {
        const { data } = await api.put(path, body, { headers: { 'Content-Type': 'multipart/form-data' } })
        if (!data.revision || attempt !== epoch.current) throw new Error('Invalid draft')
        server.current = value
        revision.current = data.revision
        setVersion(data.revision)
        setStatus('saved')
        return data.revision
      } catch (error) {
        if (attempt === epoch.current) {
          conflict.current = error.response?.status === 409
          setStatus(conflict.current ? 'conflict' : error.response?.status === 415 ? 'format' : 'error')
        }
        throw error
      } finally { pending.current = false }
    })
    queue.current = task.catch(() => {})
    return task
  }, [path])

  useEffect(() => {
    const value = snapshot(formData, audioBlob, review)
    if (same(server.current, value) || conflict.current) return
    timer.current = setTimeout(() => { flush(value).catch(() => {}) }, visible ? 700 : 0)
    return () => clearTimeout(timer.current)
  }, [formData, audioBlob, review, flush, retry, visible])

  useEffect(() => {
    if (!dirty) return
    const warn = event => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const reset = () => {
    epoch.current++
    clearTimeout(timer.current)
    install(empty(), null, false, '')
  }
  async function discard() {
    clearTimeout(timer.current)
    setStatus('loading')
    await queue.current
    try {
      if (revision.current) await api.delete(path, { params: { revision: revision.current } })
      reset()
    } catch { conflict.current = true; setStatus('conflict') }
  }
  return {
    formData, setFormData, audioBlob, setAudioBlob, review, setReview,
    status, version, dirty, reload, reset, discard,
    markConflict: () => { conflict.current = true; setStatus('conflict') },
    retry: () => { setStatus('saving'); setRetry(n => n + 1) },
    save: () => flush(current),
  }
}
