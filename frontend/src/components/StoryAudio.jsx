import { useEffect, useState } from 'react'
import api from '../api/client'

export default function StoryAudio({ memory, en }) {
  const [src, setSrc] = useState('')
  const [extension, setExtension] = useState('mp3')
  const [state, setState] = useState('')
  useEffect(() => () => { if (src) URL.revokeObjectURL(src) }, [src])
  if (!memory.has_original) return null
  const load = async () => {
    setState('loading')
    try {
      const { data } = await api.get('/memorials/' + memory.memorial_id + '/memories/' + memory.id + '/original', { responseType: 'blob' })
      setExtension(({ 'audio/mp4': 'm4a', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/flac': 'flac' })[data.type] || 'mp3')
      setSrc(URL.createObjectURL(data))
      setState('')
    } catch { setState('error') }
  }
  return <section className="story-original">
    {src ? <>
      <audio controls src={src} aria-label={en ? 'Original voice recording' : 'Исходная запись голоса'} />
      <a href={src} download={'voice-' + memory.id + '.' + extension}>{en ? 'Download recording' : 'Скачать запись'}</a>
    </> : <button type="button" className="btn btn-secondary" disabled={state === 'loading'} onClick={load}>
      {state === 'loading' ? (en ? 'Loading…' : 'Загружаем…') : (en ? 'Listen to the original' : 'Послушать голос')}
    </button>}
    {state === 'error' && <p role="alert">{en ? 'Could not load recording. Try again.' : 'Запись не загрузилась. Попробуйте ещё раз.'}</p>}
  </section>
}
