import { useState } from 'react'
import { familyAPI } from '../api/client'
import { useLanguage } from '../contexts/LanguageContext'

export default function RelativeCard({ person, refresh, open }) {
  const { lang } = useLanguage()
  const t = (ru, en) => lang === 'en' ? en : ru
  const [mode, setMode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [living, setLiving] = useState(person.is_living)
  const id = -person.memorial_id
  function select(next) { setMode(next); setError(''); setLiving(person.is_living) }
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (mode === 'convert') {
        const { data } = await familyAPI.convertCard(id)
        open(data.memorial_id)
        return
      }
      if (mode === 'delete') await familyAPI.deleteCard(id)
      else {
        const form = new FormData(event.currentTarget)
        await familyAPI.updateCard(id, { name:form.get('name').trim(), is_living:living,
          consent:form.has('consent'), birth_date:form.get('birth') || null,
          death_date:living ? null : form.get('death') || null })
      }
      await refresh(mode === 'delete' ? null : -id)
      select('')
    } catch (e) {
      const detail = e.response?.data?.detail
      setError(e.response?.status === 402
        ? t('Лимит мемориалов исчерпан. Карточка и связи сохранены.','Memorial limit reached. Your card and links are safe.')
        : typeof detail === 'string' ? detail : t('Проверьте данные и повторите.','Check details and retry.'))
    } finally { setBusy(false) }
  }
  return <section className="relative-card">
    <strong>{t('Личная карточка · бесплатно','Private card · free')}</strong>
    {!mode ? <div className="oak-actions">
      <button onClick={()=>select('edit')}>{t('Изменить карточку','Edit card')}</button>
      {person.can_convert && <button className="oak-primary" onClick={()=>select('convert')}>{t('Создать мемориал','Create memorial')}</button>}
      <button onClick={()=>select('delete')}>{t('Удалить карточку','Delete card')}</button>
    </div> : <form onSubmit={submit}>
      {mode === 'edit' ? <>
        <label>{t('Имя','Name')}<input name="name" defaultValue={person.name} required maxLength={255}/></label>
        <label>{t('Дата рождения','Birth date')}<input type="date" name="birth" defaultValue={person.birth_date || ''}/></label>
        <label><input type="checkbox" checked={living} onChange={e=>setLiving(e.target.checked)}/> {t('Человек жив','Living')}</label>
        {living && !person.is_living && <label><input name="consent" type="checkbox" required/> {t('Получено согласие','Consent obtained')}</label>}
        {!living && <label>{t('Дата смерти','Death date')}<input name="death" type="date" defaultValue={person.death_date || ''}/></label>}
      </> : <p>{mode === 'delete' ? t('Удалить карточку из дерева?', 'Remove this card?') : t('Создастся закрытый мемориал. Связи сохранятся. Понадобится одно место по тарифу.','Creates a private memorial using one plan slot. Links are preserved.')}</p>}
      <div className="oak-actions"><button disabled={busy} type="button" onClick={()=>select('')}>{t('Отмена','Cancel')}</button>
        <button disabled={busy} className="oak-primary" type="submit">{mode === 'edit' ? t('Сохранить','Save') : t('Подтвердить','Confirm')}</button></div>
      {error && <p role="alert">{error}</p>}
    </form>}
  </section>
}
