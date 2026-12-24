import {memorialName} from '../utils/memorialName'
import RelationshipTypeSelect from '../components/RelationshipTypeSelect'
import {choiceLabel,prepareRelativeGender} from '../utils/relationshipChoices'
import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import CreateMemorialTutorial from '../components/CreateMemorialTutorial'
import { useNavigate, useSearchParams } from 'react-router-dom'
import api, { memorialsAPI, familyAPI } from '../api/client'
import { useLanguage } from '../contexts/LanguageContext'
import {
  parseDateFieldForSubmit,
  formatDateWithDots,
  dateCursorPosition,
} from '../utils/dateInput'
import './MemorialCreate.css'

function MemorialCreate() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { t, lang } = useLanguage()
  const [formData, setFormData] = useState({
    birth_city: '',
    name: '',
    description: '',
    birth_date: '',
    death_date: '',
    is_public: false,
    voice_gender: '',
    maiden_name: '',
  })
  const [unknownCity,setUnknownCity]=useState(false)
  const [matches,setMatches]=useState([])
  const [confirmed,setConfirmed]=useState(false)
  const [error, setError] = useState(null)
  const en = lang === 'en'
  useEffect(() => {
    if (error) document.querySelector('.memorial-form [role="alert"]')?.focus()
  }, [error])
  const [loading, setLoading] = useState(false)
  const [savedPage, setSavedPage] = useState(null)
  const [linkEnabled, setLinkEnabled] = useState(false)
  const [relativeQuery, setRelativeQuery] = useState('')
  const [relatives, setRelatives] = useState([])
  const [relative, setRelative] = useState(null)
  const [relationshipType, setRelationshipType] = useState('')
  const [relativeGender,setRelativeGender] = useState('')
  const [customLabel,setCustomLabel] = useState('')
  const [linkPublic, setLinkPublic] = useState(false)
  const [similarPages, setSimilarPages] = useState([])
  const [searchError, setSearchError] = useState('')
  const [living, setLiving] = useState(false)
  useEffect(()=>{setMatches([]);setConfirmed(false)},[formData.name,formData.birth_date,formData.death_date,formData.birth_city,unknownCity,living])
  const [livingConsent, setLivingConsent] = useState(false)
  useEffect(() => {
    let active = true
    if (formData.name.trim().length < 3 || savedPage) { setSimilarPages([]); return }
    const timer = setTimeout(() => api.get('/kin/search',{params:{q:formData.name.trim()}}).then(res => {
      if (active) setSimilarPages(res.data)
    }).catch(() => { if (active) setSimilarPages([]) }), 350)
    return () => { active = false; clearTimeout(timer) }
  }, [formData.name, savedPage])
  useEffect(() => {
    let active = true
    if (!linkEnabled) return
    const timer = setTimeout(() => familyAPI.searchMemorials(relativeQuery.trim()).then(res => {
      if (active) { setRelatives(res.data.filter(m => m.id !== savedPage?.id)); setSearchError('') }
    }).catch(() => { if (active) setSearchError(lang === 'ru' ? 'Не удалось загрузить родственников.' : 'Could not load relatives.') }), 250)
    return () => { active = false; clearTimeout(timer) }
  }, [linkEnabled, relativeQuery, savedPage?.id, lang])

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const handleDateInput = (field) => (e) => {
    const el = e.target
    const cursorBefore = el.selectionStart ?? el.value.length
    const digitsBeforeCursor = el.value.slice(0, cursorBefore).replace(/\D/g, '').length
    const formatted = formatDateWithDots(el.value)
    const newCursor = Math.min(dateCursorPosition(digitsBeforeCursor), formatted.length)
    el.value = formatted
    el.setSelectionRange(newCursor, newCursor)
    setFormData((prev) => ({ ...prev, [field]: formatted }))
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError(null)

    const br = parseDateFieldForSubmit(formData.birth_date)
    const dr = parseDateFieldForSubmit(living ? '' : formData.death_date)
    if (!formData.name.trim() || (br.iso && dr.iso && dr.iso < br.iso)) {
      setError(!formData.name.trim() ? (en ? 'Enter a name.' : 'Укажите имя.') :
        (en ? 'Check the dates. Death cannot precede birth.' : 'Проверьте даты. Дата смерти не может быть раньше даты рождения.'))
      setLoading(false)
      return
    }
    if (!br.ok || !dr.ok) {
      setError(t('detail.date_invalid'))
      setLoading(false)
      return
    }

    try {
      const birth_city=living||unknownCity?'':formData.birth_city.trim()
      if (!savedPage && !confirmed && birth_city && br.iso && dr.iso) {
        const {data}=await api.post('/kin/matches',{name:formData.name.trim(),birth_city,birth_date:br.iso,death_date:dr.iso})
        if(data.length){
          setMatches(data)
          requestAnimationFrame(()=>document.getElementById('exact-match')?.focus())
          return
        }
      }
      const submitData = {
        ...formData, birth_city,
        name: formData.name.trim(),
        language: lang,
        birth_date: br.iso ? `${br.iso}T00:00:00Z` : null,
        death_date: dr.iso ? `${dr.iso}T00:00:00Z` : null,
        voice_gender: formData.voice_gender || null,
        gender: formData.voice_gender || null,
        maiden_name: formData.voice_gender==='female' ? formData.maiden_name.trim() || null : null,
      }

      if(linkEnabled&&relative)await prepareRelativeGender(memorialsAPI,relative.id,relativeGender,lang)
      const page = savedPage || (await memorialsAPI.create(submitData)).data
      setSavedPage(page)
      if (linkEnabled && relative) {
        const response = await familyAPI.createRelationship(page.id, { related_memorial_id: relative.id, relationship_type: relationshipType, custom_label: relationshipType==='custom'?customLabel:undefined, is_public: linkPublic })
        navigate(`/memorials/${page.id}?tab=family`, { state: { justCreated: true, familyRequestPending: response.data?.status === 'pending' } })
      } else navigate(`/memorials/${page.id}`, { state: { justCreated: true } })
    } catch (err) {
      if(err.relationshipExplanation){setError(err.message);return}
      const errorData = err.response?.data
      if (errorData?.detail) {
        if (Array.isArray(errorData.detail)) {
          const errorMessages = errorData.detail.map((e) => {
            const field = e.loc?.join('.') || t('detail.validation_field')
            return `${field}: ${e.msg}`
          })
          setError(errorMessages.join('\n'))
        } else {
          setError(errorData.detail)
        }
      } else {
        setError(t('memorialCreate.error_create'))
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="memorial-create">
      {params.get('welcome') === '1' && <CreateMemorialTutorial onClose={() => {
        const next = new URLSearchParams(params)
        next.delete('welcome')
        setParams(next, {replace:true})
      }} inForm />}
      <div className="memorial-create-card">
        <div className="memorial-create-header">

          <h1>{t('memorialCreate.title')}</h1>
          <p>{en ? 'Start with a name. You can add photos, dates and stories later.' : 'Укажите имя и город рождения, если он известен. Фото и даты можно добавить позже.'}</p>
        </div>
        <form
          onSubmit={handleSubmit}
          className="memorial-form"
          lang={lang === 'en' ? 'en' : 'ru'}
        >
          {error && (
            <div className="error-message" tabIndex={-1} role="alert">
              {typeof error === 'string' ? (
                <pre style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{error}</pre>
              ) : (
                t('memorialCreate.error_create')
              )}
            </div>
          )}

          <fieldset disabled={!!savedPage} style={{ border: 0, margin: 0, padding: 0 }}>
          <div className="form-group">
            <label htmlFor="name">{t('detail.label_name')}</label>
            <input
              type="text"
              id="name" maxLength={255}
              name="name"
              value={formData.name}
              onChange={handleChange}
              required
              placeholder={t('memorialCreate.name_placeholder')}
            />
          </div>

          <fieldset className="gender-choice">
            <legend>{t('memorialCreate.gender_label')}</legend>
            {['female', 'male', ''].map(value => <label key={value}>
              <input type="radio" name="voice_gender" value={value}
                checked={formData.voice_gender === value} onChange={handleChange} />
              {!value ? (en ? 'Unspecified' : 'Не указан') : value === 'female' ? (en ? 'Female' : 'Женский') : (en ? 'Male' : 'Мужской')}
            </label>)}
          </fieldset>
          <details className="create-optional">
            <summary>{en ? 'Dates, biography and other names' : 'Даты, биография и фамилия при рождении'}</summary>
          {formData.voice_gender==='female' && <div className="form-group"><label htmlFor="maiden_name">{lang==='en'?'Birth surname (optional)':'Девичья / прежняя фамилия (необязательно)'}</label><input id="maiden_name" name="maiden_name" maxLength={255} value={formData.maiden_name} onChange={handleChange}/></div>}
          <div className="form-group">
            <label htmlFor="description">{t('detail.label_description')}</label>
            <textarea
              id="description"
              name="description"
              value={formData.description}
              onChange={handleChange}
              rows="4"
              placeholder={t('memorialCreate.description_placeholder')}
            />
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="birth_date">{t('detail.label_birth')}</label>
              <input
                type="text"
                id="birth_date"
                name="birth_date"
                value={formData.birth_date}
                onChange={handleDateInput('birth_date')}
                placeholder={t('memorialCreate.date_placeholder')}
                autoComplete="off"
                inputMode="numeric"
                maxLength={10}
                spellCheck={false}
              />
            </div>

            <div className="form-group">
              <label htmlFor="death_date">{t('detail.label_death')}</label>
              <input
                type="text"
                id="death_date"
                disabled={living}
                name="death_date"
                value={formData.death_date}
                onChange={handleDateInput('death_date')}
                placeholder={t('memorialCreate.date_placeholder')}
                autoComplete="off"
                inputMode="numeric"
                maxLength={10}
                spellCheck={false}
              />
            </div>
          </div>

          </details>
          <div className="creation-privacy">
            <label className="checkbox-label">
              <input type="checkbox" name="is_public" checked={formData.is_public} onChange={handleChange} />
              {en ? 'Make the page public' : 'Сделать страницу публичной'}
            </label>
            <p>{formData.is_public ? (en ? 'The page will appear in search. Anyone with the link can view photos and ask the memorial about shared stories.' : 'Страницу можно будет найти в поиске. По ссылке любой сможет увидеть фото и задать мемориалу вопросы по воспоминаниям.') :
              (en ? 'The page is private. You decide whom to invite.' : 'Страница закрыта. Вы сами решаете, кого пригласить.')}</p>
          </div>
          <label className="checkbox-label"><input type="checkbox" checked={living} onChange={e => setLiving(e.target.checked)} /><span>{lang === 'ru' ? 'Человек жив' : 'This person is living'}</span></label>
          {living && <label className="checkbox-label"><input type="checkbox" required checked={livingConsent} onChange={e => setLivingConsent(e.target.checked)} /><span>{lang === 'ru' ? 'У меня есть согласие этого человека на создание его страницы.' : 'I have this person’s consent to create their page.'}</span></label>}
          </fieldset>
          {!living&&<div className="form-group">
            <label htmlFor="birth_city">{en?'Birth town':'Город рождения'}</label>
            <input id="birth_city" name="birth_city" maxLength={100} required={!unknownCity} disabled={unknownCity||!!savedPage}
              value={unknownCity?'':formData.birth_city} pattern=".*\S.*" onChange={handleChange}/>
            <label><input type="checkbox" checked={unknownCity} disabled={!!savedPage} onChange={e=>setUnknownCity(e.target.checked)}/> {en?'I don’t know the town':'Не знаю город рождения'}</label>
            <small>{en?'If listed, the town will appear in search.':'Если мемориал доступен в поиске, город будет виден в результатах.'}</small>
          </div>}
          {matches.length>0&&<section id="exact-match" className="form-group" tabIndex={-1} role="alert">
            <strong>{en?'A memorial may already exist':'Возможно, мемориал уже существует'}</strong>
            <p>{en?'Full name, both dates and birth town match.':'Совпали ФИО, даты рождения и ухода, город рождения.'}</p>
            {matches.map(m=><p key={m.id}>{m.name} · {m.town} · <Link target="_blank" rel="noopener noreferrer" to={m.owned?'/memorials/'+m.id:'/kin?q='+encodeURIComponent(m.name)+'&target='+m.id}>{m.owned?(en?'Open':'Открыть'):(en?'Request access':'Запросить доступ')}</Link></p>)}
            <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> {en?'Create a separate memorial anyway':'Всё равно создать отдельный мемориал'}</label>
          </section>}
          {!matches.length&&similarPages.length > 0 && <section className="form-group">
            <p>{en?'Similar pages. Check before creating a duplicate.':'Найдены похожие страницы. Проверьте, нет ли уже такого мемориала.'}</p>
            {similarPages.map(m=><p key={m.id}>{m.name} {[m.birth_year,m.death_year].filter(Boolean).join(' – ')} {m.town}</p>)}
            <Link to={'/kin?q='+encodeURIComponent(formData.name.trim())} target="_blank" rel="noopener noreferrer">{en?'Find a memorial and request access':'Найти мемориал и запрос доступа'} →</Link>
          </section>}
          {savedPage && <p role="status">{lang === 'ru' ? 'Страница уже создана. Повторите только сохранение связи или добавьте её позже.' : 'The page has been created. Retry the relationship or add it later.'} <Link to={`/memorials/${savedPage.id}?tab=family`}>{lang === 'ru' ? 'Открыть дерево' : 'Open tree'}</Link></p>}
          <div className="form-group"><label className="checkbox-label"><input type="checkbox" checked={linkEnabled} disabled={loading} onChange={e => setLinkEnabled(e.target.checked)} /><span>{lang === 'ru' ? 'Связать с родственником сейчас (необязательно)' : 'Link a relative now (optional)'}</span></label></div>
          {linkEnabled && <section className="form-group">
            <label htmlFor="create-relative-search">{lang === 'ru' ? 'Найти существующий мемориал родственника' : 'Find an existing relative memorial'}</label>
            <input id="create-relative-search" value={relativeQuery} disabled={loading} onChange={e => { setRelativeQuery(e.target.value); setRelative(null); setRelatives([]) }} />
            {searchError && <p role="alert">{searchError}</p>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{relatives.map(m => <button className="btn" type="button" disabled={loading} aria-pressed={relative?.id === m.id} key={m.id} onClick={() => setRelative(m)}>{memorialName(m)} {m.birth_date ? m.birth_date.slice(0,4) : ''}</button>)}</div>
            <label htmlFor="create-relation">{lang === 'ru' ? 'Этот родственник приходится создаваемому человеку' : 'This relative is related to the new person as'}</label>
            <RelationshipTypeSelect id="create-relation" type={relationshipType} gender={relativeGender} disabled={loading} onChange={o=>{setRelationshipType(o.type);setRelativeGender(o.gender||'')}}/>
            {relationshipType==='custom'&&<label>{lang==='en'?'Describe the relationship':'Название связи'}<input required maxLength={100} value={customLabel} onChange={e=>setCustomLabel(e.target.value)}/></label>}
            {relative&&<p>{relative.name} — {relationshipType==='custom'?customLabel:choiceLabel(relationshipType,relativeGender,lang)} {lang==='en'?'of':'для'} {formData.name}.</p>}
            <label className="checkbox-label"><input type="checkbox" checked={linkPublic} disabled={loading} onChange={e => setLinkPublic(e.target.checked)} /><span>{lang === 'ru' ? 'Показывать связь публично' : 'Show relationship publicly'}</span></label>
            <p className="form-hint">{lang === 'ru' ? 'Другой владелец должен подтвердить связь. Это не выдаёт права редактирования. Можно пропустить этот шаг.' : 'A different owner must approve the link. It does not grant editing rights. You can skip this step.'}</p>
          </section>}
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={loading || (matches.length>0&&!confirmed) || (linkEnabled && (!relative || !relationshipType || (relationshipType==='custom'&&!customLabel.trim())))}>
              {loading ? t('memorialCreate.creating') : savedPage ? (en ? 'Continue' : 'Продолжить') : t('memorialCreate.submit')}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => navigate('/')}
            >
              {t('detail.cancel')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default MemorialCreate
