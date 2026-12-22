import { useEffect, useState } from 'react'
import apiClient from '../api/client'
import './ChatAddress.css'

export default function ChatAddress({ memorialId, lang }) {
  const [saved, setSaved] = useState(null)
  const [mode, setMode] = useState('neutral')
  const [nickname, setNickname] = useState('')
  const [status, setStatus] = useState('loading')
  const tr = (ru, en) => lang === 'en' ? en : ru
  const path = `/memorials/${memorialId}/chat-preferences`
  function apply(data) {
    setSaved(data)
    setMode(data.mode)
    setNickname(data.nickname || '')
  }
  useEffect(() => {
    let active = true
    apiClient.get(path).then(({ data }) => {
      if (active) { apply(data); setStatus('') }
    }).catch(() => { if (active) setStatus('error') })
    return () => { active = false }
  }, [path])
  const name = mode === 'neutral' ? '' : nickname.trim()
  const changed = saved && (mode !== saved.mode || name !== (saved.nickname || ''))
  async function save() {
    setStatus('saving')
    try {
      const { data } = await apiClient.put(path, { mode, nickname: name || null })
      apply(data)
      setStatus('saved')
    } catch (error) {
      if (error.response?.status === 403) {
        apply({ eligible: false, mode: 'neutral' })
        setStatus('')
      } else setStatus(error.response?.status === 422 ? 'invalid' : 'error')
    }
  }
  const modes = [
    ['neutral', tr('Нейтрально', 'Neutral')],
    ['informal', tr('На «ты»', 'Informal')],
    ['formal', tr('На «вы»', 'Formal')],
  ]
  const example = mode === 'neutral' ? tr('Я помню то лето на даче.', 'I remember that summer at the cottage.')
    : mode === 'informal' ? tr('помнишь то лето на даче?', 'remember that summer at the cottage?')
    : tr('помните то лето на даче?', 'do you remember that summer at the cottage?')
  const line = name ? name + ', ' + example : example[0].toUpperCase() + example.slice(1)
  return <section className="chat-settings-section chat-address">
    <h4>{tr('Как к вам обращаться?', 'How should you be addressed?')}</h4>
    {saved?.eligible ? <>
      <div className="address-options" role="group" aria-label={tr('Форма обращения', 'Form of address')}>
        {modes.map(([key, title]) => <button key={key} type="button" disabled={status === 'saving'}
          aria-pressed={mode === key} onClick={() => { setMode(key); setStatus('') }}>{title}</button>)}
      </div>
      {mode !== 'neutral' && <label>{tr('Как вас называл близкий человек?', 'What did your loved one call you?')}
        <input value={nickname} maxLength={48} autoComplete="off" disabled={status === 'saving'}
          placeholder={tr('Например, Сонька · необязательно', 'e.g. Sonya · optional')}
          onChange={event => { setNickname(event.target.value); setStatus('') }} />
      </label>}
      <div className="address-example" aria-live="polite"><small>{tr('Пример обращения', 'Example')}</small>{line}</div>
      <p>{mode === 'neutral' && saved.nickname ? tr('После сохранения обращение удалится.', 'Saving will remove your nickname.')
        : tr('Только для ваших новых разговоров в этом мемориале.', 'Only for your future replies in this memorial.')}</p>
      {changed && <button className="btn btn-primary" type="button" disabled={status === 'saving'} onClick={save}>
        {status === 'saving' ? tr('Сохраняем…', 'Saving…') : tr('Сохранить обращение', 'Save preference')}</button>}
    </> : saved && <p>{tr('Сейчас обращение нейтральное. Выбор появится, когда вы подтвердите почту, а владелец мемориала укажет ваше родство в разделе «Доступ».', 'Replies are neutral. Verify your email and ask the memorial owner to confirm your relationship under Access to unlock this setting.')}</p>}
    <div role="status">{status === 'saved' ? tr('Обращение сохранено', 'Preference saved')
      : status === 'loading' ? tr('Загрузка…', 'Loading…')
      : status === 'invalid' ? tr('Используйте буквы, пробелы, дефис, точку или апостроф.', 'Use letters, spaces, hyphens, periods or apostrophes.')
      : status === 'error' ? tr('Не удалось обновить настройки. Попробуйте ещё раз.', 'Could not update preferences. Please try again.') : ''}</div>
  </section>
}
