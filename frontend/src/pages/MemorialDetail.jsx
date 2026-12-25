import {Favorite} from '../components/Hub'
import {NameFields,PersonDate} from '../components/Identity'
import MemorialDialog from '../components/MemorialDialog'
import FirstSteps from '../components/FirstSteps'
import MemorialShare from '../components/MemorialShare'
import MemorialActions from '../components/MemorialActions'
import { fullMemorialDate } from '../utils/memorialDates'
import {memorialName} from '../utils/memorialName'
import PrivateMemorialAccess from '../components/PrivateMemorialAccess'
import { useState, useEffect } from 'react'
import { Link, useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom'
import { memorialsAPI, invitesAPI, accessAPI } from '../api/client'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../contexts/LanguageContext'
import PhotoPortraitEditor from '../components/PhotoPortraitEditor'
import MediaGallery from '../components/MediaGallery'
import MemoryList from '../components/MemoryList'
import AvatarChat from '../components/AvatarChat'
import FamilyTree from '../components/FamilyTree'
import OwnershipTransferPanel from '../components/OwnershipTransferPanel'
import LifeTimeline from '../components/LifeTimeline'
import OnboardingTour from '../components/OnboardingTour'
import { buildContributeInviteUrl } from '../utils/inviteUrl'
import { formatDateWithDots, dateCursorPosition, parseDateFieldForSubmit } from '../utils/dateInput'
import { ThemedMemorial, MemorialAppearanceEditor } from '../components/MemorialAppearance'
import { MemorialSigns, MemorialSignsJournal } from '../components/MemorialSigns'
import './MemorialDetail.css'

const MEMORIAL_TABS = new Set(['media', 'memories', 'chat', 'family', 'timeline'])

function MemorialDetail() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const { t, lang } = useLanguage()
  const [memorial, setMemorial] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [accessDenied,setAccessDenied] = useState(false)
  const [albumRevision, setAlbumRevision] = useState(0)
  const [activeTab, setActiveTab] = useState('media')
  const [mountedTabs, setMountedTabs] = useState(new Set(['media']))
  const [showTour, setShowTour] = useState(false)
  const [portraitEditor, setPortraitEditor] = useState(null)
  const [editing, setEditing] = useState(false)
  const [previousLook, setPreviousLook] = useState()
  const [showAppearance, setShowAppearance] = useState(false)
  const [signs, setSigns] = useState(null)
  const [showSignsJournal, setShowSignsJournal] = useState(false)
  const [voice,setVoice]=useState(0)
  useEffect(()=>{
    if(searchParams.has('signs')) setShowSignsJournal(true)
    if(searchParams.has('voice')) setVoice(n=>n+1)
  },[id,searchParams.get('signs'),searchParams.get('voice')])
  const [editFormData, setEditFormData] = useState({
    name: '',
    description: '',
    birth_date: '',
    death_date: '',
    is_public: false,
    voice_gender: '',
    gender: '',
    maiden_name: '',
  })
  const [submitting, setSubmitting] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const [sharing, setSharing] = useState(false)

  // Invite modal state
  const [showInviteModal, setShowInviteModal] = useState(false)
  const [inviteLabel, setInviteLabel] = useState('')
  const [creatingInvite, setCreatingInvite] = useState(false)
  const [createdInviteUrl, setCreatedInviteUrl] = useState(null)
  const [inviteList, setInviteList] = useState([])
  const [inviteListLoading, setInviteListLoading] = useState(false)

  // Access management state
  const [showAccessPanel, setShowAccessPanel] = useState(false)
  const [accessList, setAccessList] = useState([])
  const [accessListLoading, setAccessListLoading] = useState(false)
  const [accessGrantEmail, setAccessGrantEmail] = useState('')
  const [accessGrantRole, setAccessGrantRole] = useState('viewer')
  const [siteAdmins, setSiteAdmins] = useState([])
  const [adminEmail, setAdminEmail] = useState('')
  const [adminBusy, setAdminBusy] = useState(false)
  const [grantingAccess, setGrantingAccess] = useState(false)
  const [accessError, setAccessError] = useState(null)
  const [pendingRequests, setPendingRequests] = useState([])
  const [pendingRequestsLoading, setPendingRequestsLoading] = useState(false)
  const [pendingMemories, setPendingMemories] = useState([])
  const [composing, setComposing] = useState(false)
  const selectSection = key => {
    setComposing(key === 'add')
    const tab = key === 'add' ? 'memories' : key
    handleTabClick(tab)
    const params = new URLSearchParams(searchParams)
    params.set('tab', tab)
    navigate({ search: params.toString(), hash: location.hash }, { replace: true, state: location.state })
    requestAnimationFrame(() => document.querySelector('.memory-content-start')?.scrollIntoView({ block: 'start' }))
  }
  const [pendingMemoriesLoading, setPendingMemoriesLoading] = useState(false)

  useEffect(() => {
    loadMemorial()
  }, [id])

  useEffect(() => {
    setMountedTabs(new Set(['media']))
    setActiveTab('media')
    setComposing(false)
    setPreviousLook(undefined)
    setShowAppearance(false)
    setSharing(false)
    setShowSignsJournal(searchParams.has("signs"))
    setVoice(searchParams.has("voice")?1:0)
  }, [id])

  useEffect(() => {
    const tab = searchParams.get('tab')
    if (!tab || !MEMORIAL_TABS.has(tab)) return
    setActiveTab(tab)
    setMountedTabs((prev) => new Set([...prev, tab]))
    if (tab === 'chat') {
      try { localStorage.setItem('onboarding_chat_tried', '1') } catch { /* Storage unavailable. */ }
    }
  }, [id, searchParams])

  const [showWelcome, setShowWelcome] = useState(!!location.state?.justCreated)
  useEffect(() => { setShowWelcome(!!location.state?.justCreated) }, [id, location.state])

  const handleTabClick = (tab) => {
    setActiveTab(tab)
    setMountedTabs((prev) => new Set([...prev, tab]))
    if (tab === 'chat') {
      try { localStorage.setItem('onboarding_chat_tried', '1') } catch { /* Storage unavailable. */ }
    }
  }

  useEffect(() => {
    if (memorial?.owner_id !== user?.id) return
    let cancelled = false
    const refresh = () => memorialsAPI.getPendingMemories(id).then(res => {
      if (!cancelled) setPendingMemories(res.data)
    }).catch(() => { /* Keep the last known count if offline. */ })
    const timer = setInterval(refresh, 30000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [id, memorial?.owner_id, user?.id])

  const loadMemorial = async () => {
    setError(null);setAccessDenied(false)
    try {
      if (!memorial) setLoading(true)
      const response = await memorialsAPI.get(id)
      setMemorial(response.data)
      if (response.data.owner_id === user?.id) {
        setPendingMemoriesLoading(true)
        memorialsAPI.getPendingMemories(id).then(res => setPendingMemories(res.data))
          .catch(() => setPendingMemories([])).finally(() => setPendingMemoriesLoading(false))
      }
      // Заполняем форму редактирования
      setEditFormData({
        id:response.data.id,
        ...Object.fromEntries(['surname','given_name','patronymic','no_patronymic','birth_city','birth_year_only','death_year_only'].filter(k=>response.data[k]!=null).map(k=>[k,response.data[k]])),
        name: response.data.name || '',
        description: response.data.description || '',
        birth_date: response.data.birth_date
          ? response.data.birth_date.slice(0, 10).split('-').reverse().join('.')
          : '',
        death_date: response.data.death_date
          ? response.data.death_date.slice(0, 10).split('-').reverse().join('.')
          : '',
        is_public: response.data.is_public || false,
        voice_gender: response.data.voice_gender || '',
        gender: response.data.gender || '',
        maiden_name: response.data.maiden_name || '',
      })
    } catch (err) {
      setAccessDenied([401,403].includes(err.response?.status))
      setError(err.response?.data?.detail || t('detail.error_load'))
    } finally {
      setLoading(false)
    }
  }

  const handleDelete = async () => {
    if (!confirm(t('detail.delete_confirm', { name: memorial.name }))) return
    setDeleting(true)
    try {
      await memorialsAPI.delete(id)
      navigate('/')
    } catch (err) {
      alert(err.response?.data?.detail || t('detail.delete_error'))
      setDeleting(false)
    }
  }

  const handleSetCover = (mediaId) => setPortraitEditor({ kind: 'cover', mediaId })
  const openAvatarEditor = () => setPortraitEditor({ kind: 'avatar' })
  const handlePortraitSaved = async (saved) => {
    setMemorial((previous) => ({ ...previous, ...saved }))
    setPortraitEditor(null)
  }

  const handleEditDateInput = (field) => (e) => {
    const el = e.target
    const cursorBefore = el.selectionStart ?? el.value.length
    const digitsBeforeCursor = el.value.slice(0, cursorBefore).replace(/\D/g, '').length
    const formatted = formatDateWithDots(el.value)
    const newCursor = Math.min(dateCursorPosition(digitsBeforeCursor), formatted.length)
    el.value = formatted
    el.setSelectionRange(newCursor, newCursor)
    setEditFormData((prev) => ({ ...prev, [field]: formatted }))
  }

  const handleUpdate = async (e) => {
    e.preventDefault()
    const br = parseDateFieldForSubmit(editFormData.birth_date)
    const dr = parseDateFieldForSubmit(editFormData.death_date)
    if (!br.ok || !dr.ok) {
      alert(t('detail.date_invalid'))
      return
    }
    setSubmitting(true)
    try {
      const submitData = {
        ...editFormData,
        birth_date: br.iso ? `${br.iso}T00:00:00Z` : null,
        death_date: dr.iso ? `${dr.iso}T00:00:00Z` : null,
        voice_gender: editFormData.voice_gender || null,
        gender: editFormData.gender || null,
        maiden_name: editFormData.gender==='female' ? editFormData.maiden_name.trim() || null : null,
      }
      delete submitData.id
      delete submitData.is_public
      if (!isActualOwner) {
        delete submitData.voice_gender
        delete submitData.birth_city
      }
      await memorialsAPI.update(id, submitData)
      setEditing(false)
      await loadMemorial()
    } catch (err) {
      const errorData = err.response?.data
      if (errorData?.detail) {
        if (Array.isArray(errorData.detail)) {
          const errorMessages = errorData.detail.map((err) => {
            const field = err.loc?.join('.') || t('detail.validation_field')
            return `${field}: ${err.msg}`
          })
          alert(errorMessages.join('\n'))
        } else {
          alert(errorData.detail)
        }
      } else {
        alert(t('detail.update_error'))
      }
    } finally {
      setSubmitting(false)
    }
  }

  const openInviteModal = async () => {
    setShowInviteModal(true)
    setCreatedInviteUrl(null)
    setInviteLabel('')
    setInviteListLoading(true)
    try {
      const res = await invitesAPI.list(id)
      setInviteList(res.data)
    } catch {
      setInviteList([])
    } finally {
      setInviteListLoading(false)
    }
  }

  const handleCreateInvite = async () => {
    setCreatingInvite(true)
    try {
      const res = await invitesAPI.create(id, { label: inviteLabel || null })
      setCreatedInviteUrl(buildContributeInviteUrl(res.data.token) || res.data.invite_url)
      setInviteList(prev => [...prev, res.data])
    } catch {
      alert(t('detail.invite_create_error'))
    } finally {
      setCreatingInvite(false)
    }
  }

  const handleRevokeInvite = async (token) => {
    if (!confirm(t('detail.revoke_invite_confirm'))) return
    try {
      await invitesAPI.revoke(token)
      setInviteList(prev => prev.filter(i => i.token !== token))
      if (createdInviteUrl && createdInviteUrl.includes(token)) {
        setCreatedInviteUrl(null)
      }
    } catch {
      alert(t('detail.revoke_invite_error'))
    }
  }

  const openAccessPanel = async () => {
    setShowAccessPanel(true)
    if (user?.is_service_owner) accessAPI.listAdmins().then((res) => setSiteAdmins(res.data)).catch(() => setAccessError(lang === 'ru' ? 'Не удалось загрузить администраторов.' : 'Could not load administrators.'))
    setAccessError(null)
    setAccessListLoading(true)
    setPendingRequestsLoading(true)
    setPendingMemoriesLoading(true)
    try {
      const [accessRes, requestsRes, pendingMemRes] = await Promise.all([
        accessAPI.list(id),
        accessAPI.listRequests(id).catch(() => ({ data: [] })),
        memorialsAPI.getPendingMemories(id).catch(() => ({ data: [] })),
      ])
      setAccessList(accessRes.data)
      setPendingRequests(requestsRes.data)
      setPendingMemories(pendingMemRes.data)
    } catch {
      setAccessList([])
    } finally {
      setAccessListLoading(false)
      setPendingRequestsLoading(false)
      setPendingMemoriesLoading(false)
    }
  }

  const handleApproveMemory = async (memoryId) => {
    try {
      await memorialsAPI.approveMemory(id, memoryId)
      setPendingMemories(prev => prev.filter(m => m.id !== memoryId))
    } catch (err) {
      alert(err.response?.data?.detail || t('detail.approve_memory_error'))
    }
  }

  const handleRejectMemory = async (memoryId) => {
    if (!window.confirm(t('detail.reject_memory_confirm'))) return
    try {
      await memorialsAPI.rejectMemory(id, memoryId)
      setPendingMemories(prev => prev.filter(m => m.id !== memoryId))
    } catch (err) {
      alert(err.response?.data?.detail || t('detail.reject_memory_error'))
    }
  }

  const handleApproveRequest = async (requestId) => {
    try {
      const res = await accessAPI.approveRequest(id, requestId)
      setPendingRequests(prev => prev.filter(r => r.id !== requestId))
      setAccessList(prev => {
        const idx = prev.findIndex(e => e.user_id === res.data.user_id)
        if (idx >= 0) return prev.map((e, i) => i === idx ? res.data : e)
        return [...prev, res.data]
      })
    } catch (err) {
      setAccessError(err.response?.data?.detail || t('detail.access_approve_error'))
    }
  }

  const handleRejectRequest = async (requestId) => {
    try {
      await accessAPI.rejectRequest(id, requestId)
      setPendingRequests(prev => prev.filter(r => r.id !== requestId))
    } catch (err) {
      setAccessError(err.response?.data?.detail || t('detail.access_reject_error'))
    }
  }

  const handleGrantAccess = async () => {
    if (!accessGrantEmail.trim()) return
    setGrantingAccess(true)
    setAccessError(null)
    try {
      const res = await accessAPI.grant(id, { email: accessGrantEmail.trim(), role: accessGrantRole })
      setAccessList(prev => [...prev, res.data])
      setAccessGrantEmail('')
    } catch (err) {
      setAccessError(err.response?.data?.detail || t('detail.access_grant_error'))
    } finally {
      setGrantingAccess(false)
    }
  }

  const handleAdminChange = async (email, enabled) => {
    setAdminBusy(true)
    setAccessError(null)
    try {
      await accessAPI.updateAdmin(email.trim(), enabled)
      const res = await accessAPI.listAdmins()
      setSiteAdmins(res.data)
      setAdminEmail('')
    } catch (err) {
      setAccessError(err.response?.data?.detail || (lang === 'ru' ? 'Не удалось изменить права администратора.' : 'Could not change administrator rights.'))
    } finally { setAdminBusy(false) }
  }

  const [savingRelation, setSavingRelation] = useState(false)
  const setRelation = async (userId, value) => {
    setSavingRelation(true)
    setAccessError(null)
    try {
      const { data } = await accessAPI.setChatRelation(id, userId, value || null)
      setAccessList(list => list.map(item => item.user_id === userId ? data : item))
    } catch {
      setAccessError(lang === 'ru' ? 'Не удалось сохранить родство.' : 'Could not save this relationship.')
    } finally { setSavingRelation(false) }
  }

  const handleUpdateAccessRole = async (userId, newRole) => {
    setAccessError(null)
    try {
      const res = await accessAPI.update(id, userId, { role: newRole })
      setAccessList(prev => prev.map(e => e.user_id === userId ? res.data : e))
    } catch (err) {
      setAccessError(err.response?.data?.detail || t('detail.access_role_error'))
    }
  }

  const handleRevokeAccess = async (userId) => {
    if (!confirm(t('detail.access_revoke_confirm'))) return
    setAccessError(null)
    try {
      await accessAPI.revoke(id, userId)
      setAccessList(prev => prev.filter(e => e.user_id !== userId))
    } catch (err) {
      setAccessError(err.response?.data?.detail || t('detail.access_revoke_error'))
    }
  }

  if (loading) {
    return <div className="loading">{t('memorial.loading')}</div>
  }

  if (accessDenied) return <PrivateMemorialAccess key={id} memorialId={id}/>
  if (error || !memorial) {
    return <div className="error-message">{error || t('memorial.not_found')}</div>
  }

    const birthDateLabel = fullMemorialDate(memorial.birth_date) || memorial.birth_year_only || ''
  const deathDateLabel = fullMemorialDate(memorial.death_date) || memorial.death_year_only || ''

  const role = memorial.current_user_role  // 'owner' | 'editor' | 'viewer' | null
  const isOwner = role === 'owner'
  const isActualOwner = memorial.owner_id === user?.id
  const canEdit = role === 'owner' || role === 'editor'

  return (
    <div className="memorial-detail">

      {/* ── Hero Header (portrait left, name + actions right) ── */}
      {showAppearance && canEdit ? (
        <MemorialAppearanceEditor memorial={memorial} name={memorialName(memorial)}
          dates={[birthDateLabel, deathDateLabel].filter(Boolean).join('\n')}
          settings={memorial.appearance_settings} lang={lang}
          previous={previousLook} onClose={() => setShowAppearance(false)}
          onSave={async appearance_settings => {
            const response = await memorialsAPI.update(id, { appearance_settings })
            setPreviousLook(memorial.appearance_settings ?? null)
            setMemorial(previous => ({ ...previous, appearance_settings: response.data.appearance_settings }))
          }} />
      ) : (
        <ThemedMemorial memorial={memorial} name={memorialName(memorial)}
          dates={[birthDateLabel, deathDateLabel].filter(Boolean).join('\n')}
          settings={memorial.appearance_settings} lang={lang} signs={signs}
          editPhoto={canEdit && (
            <div className="cover-owner">
              <button type="button" onClick={() => setShowAppearance(true)}>
                {lang === 'ru' ? 'Оформление' : 'Appearance'}
              </button>
              <button type="button" className="cover-edit" onClick={() => setPortraitEditor({ kind: 'cover' })}>
                {t(memorial.cover_photo_id ? 'portraits.change_cover' : 'portraits.add_cover')}
              </button>
            </div>
          )} />
      )}
      {showWelcome && location.state?.familyRequestPending && <p role="status">{lang==='ru'?'Связь ждёт подтверждения.':'Link awaiting confirmation.'}</p>}
      {showWelcome && <FirstSteps key={id} lang={lang} go={selectSection} portrait={()=>setPortraitEditor({kind:'cover'})}
        invite={openInviteModal} close={()=>{setShowWelcome(false);navigate(location.pathname+location.search,{replace:true,state:null})}}
        tour={()=>{setShowWelcome(false);setShowTour(true)}}/>}
      <MemorialActions chat={memorial.allow_chat!==false} active={activeTab}
        showFamily onSelect={selectSection}
        onShare={memorial.is_public || isOwner ? () => setSharing(true) : undefined}
        pending={isActualOwner ? pendingMemories.length : 0}>
        <Favorite key={id} mid={id}/>
        <details className="memory-more">
          <summary>{canEdit?(lang==='en'?'Manage memorial':'Управление страницей'):t('tabs.timeline')}</summary>
          <div className="memory-tools hub-tools" onClick={e => { if (e.target.closest('button')) e.currentTarget.parentElement.open = false }}>
            {canEdit&&<>
              <strong>{lang==='en'?'Voice and appearance':'Голос и оформление'}</strong>
              {isActualOwner&&<button onClick={()=>{selectSection('chat');setVoice(n=>n+1)}}>{lang==='en'?'Set up voice':'Настроить голос'}</button>}
              <button onClick={()=>{setShowAppearance(true);window.scrollTo(0,0)}}>{lang==='en'?'Appearance':'Оформление'}</button>
              <strong>{lang==='en'?'Content':'Материалы'}</strong>
              {['media','memories','family'].map((key,i)=><button key={key} onClick={()=>selectSection(key)}>{(lang==='en'?['Photos','Memories','Family tree']:['Фото и записи','Воспоминания','Семейное дерево'])[i]}</button>)}
            </>}
            <button type="button" aria-pressed={activeTab === 'timeline'}
              data-tour="tab-timeline" onClick={() => selectSection('timeline')}>{t('tabs.timeline')}</button>
            {isActualOwner && <button type="button" className="btn-icon" onClick={() => setShowSignsJournal(true)}>{lang === 'ru' ? 'Знаки памяти' : 'Signs of remembrance'}</button>}
            {canEdit && (
              <button
                className="btn-edit-header"
                onClick={async () => { await loadMemorial(); setEditing(true); requestAnimationFrame(() => document.querySelector('.memorial-edit-wrap')?.scrollIntoView()) }}
                title={t('detail.btn_edit')}
              >
                ✎ {t('detail.btn_edit')}
              </button>
            )}
            {isActualOwner&&<>
              <strong>{lang==='en'?'Privacy and access':'Приватность и доступ'}</strong>
              <Link to={'/kin?tab=settings&source='+id}>{lang==='en'?'Privacy and chat':'Приватность и диалог'}</Link>
              <Link to="/kin?tab=requests">{lang==='en'?'Requests':'Обращения'}</Link>
              <button onClick={()=>setSharing(true)}>{lang==='en'?'Link, QR and ID':'Ссылка, QR-код и ID'}</button>
            </>}
            {isOwner && (
              <button
                className="btn-icon"
                onClick={openInviteModal}
                title={t('detail.btn_invite')}
              >
                ✉ {t('detail.btn_invite')}
              </button>
            )}
            {isOwner && (
              <button
                className="btn-icon"
                onClick={openAccessPanel}
                title={t('detail.btn_access')}
              >
                {lang==="en"?"Members and ownership":"Участники и передача прав"}
              </button>
            )}
            {isOwner&&<strong>{lang==='en'?'Delete page':'Удаление страницы'}</strong>}
            {isOwner && (
              <button
                className="btn-danger"
                onClick={handleDelete}
                disabled={deleting}
                title={t('detail.btn_delete')}
              >
                {deleting ? t('detail.deleting') : `✕ ${lang === 'ru' ? 'Удалить мемориал' : 'Delete memorial'}`}
              </button>
            )}
            <button
              type="button"
              className="onboarding-help-btn"
              onClick={() => setShowTour(true)}
              title={t('onboarding.help_button')}
              aria-label={t('onboarding.help_button')}
            >
              ? {lang === 'ru' ? 'Как пользоваться' : 'How to use'}
            </button>
          </div>
        </details>
      </MemorialActions>
      {memorial.allow_signs!==false&&<MemorialSigns memorialId={id} lang={lang} onChange={setSigns} />}
      {showSignsJournal && isActualOwner && <MemorialSignsJournal memorialId={id} lang={lang} onClose={() => setShowSignsJournal(false)} />}
      {/* ── Edit Form ── */}
      {editing && canEdit && (
        <div className="memorial-edit-wrap">
          <h2 className="edit-form-title">{t('detail.edit_title')}</h2>
          <form onSubmit={handleUpdate} className="edit-form" lang={lang === 'en' ? 'en' : 'ru'}>
            {memorial.surname?<NameFields data={editFormData} set={setEditFormData} en={lang==='en'}/>:<div className="form-group">
              <label htmlFor="name">{t('detail.label_name')}</label>
              <input type="text" id="name" value={editFormData.name} onChange={e=>setEditFormData({...editFormData,name:e.target.value})} required/>
            </div>}
            {isActualOwner&&<div className="form-group"><label htmlFor="birth_city">{lang==='en'?'Birth town':'Город рождения'}</label><input type="text" id="birth_city" maxLength={100} value={editFormData.birth_city||''} onChange={e=>setEditFormData({...editFormData,birth_city:e.target.value})}/></div>}
            <div className="form-group">
              <label htmlFor="description">{t('detail.label_description')}</label>
              <textarea
                id="description"
                value={editFormData.description}
                onChange={(e) => setEditFormData({ ...editFormData, description: e.target.value })}
                rows="3"
              />
            </div>
            <div className="form-row">{['birth','death'].map(side=><PersonDate key={side} side={side} en={lang==='en'} data={editFormData} set={setEditFormData} onInput={handleEditDateInput(side+'_date')}/>)}</div>
            <div className="form-group"><label htmlFor="edit-person-gender">{lang === 'en' ? 'Gender' : 'Пол человека'}</label><select id="edit-person-gender" value={editFormData.gender} onChange={e=>setEditFormData({...editFormData,gender:e.target.value})}><option value="">{lang==='en'?'Unspecified':'Не указан'}</option><option value="male">{lang==='en'?'Male':'Мужской'}</option><option value="female">{lang==='en'?'Female':'Женский'}</option></select></div>
            {editFormData.gender==='female' && <div className="form-group"><label htmlFor="edit-maiden-name">{lang==='en'?'Birth surname (optional)':'Девичья / прежняя фамилия (необязательно)'}</label><input id="edit-maiden-name" maxLength={255} value={editFormData.maiden_name} onChange={e=>setEditFormData({...editFormData,maiden_name:e.target.value})}/></div>}
            {isActualOwner && (            <div className="form-group">
              <label htmlFor="edit-voice_gender">{t('detail.voice_avatar')}</label>
              <select
                id="edit-voice_gender"
                value={editFormData.voice_gender}
                onChange={(e) => setEditFormData({ ...editFormData, voice_gender: e.target.value })}
              >
                <option value="">{t('detail.voice_unspecified')}</option>
                <option value="male">{t('detail.voice_male')}</option>
                <option value="female">{t('detail.voice_female')}</option>
              </select>
            </div>)}
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? t('detail.saving') : t('detail.save')}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => { setEditing(false); loadMemorial() }}
              >
                {t('detail.cancel')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── Description ── */}
      {!editing && memorial.description && (
        <div className="memorial-description-strip">
          <p className="memorial-description">{memorial.description}</p>
        </div>
      )}

      <div className="tab-content memory-content-start">
        {mountedTabs.has('media') && (
          <div style={{ display: activeTab === 'media' ? 'block' : 'none' }}>
            <MediaGallery
              memorialId={id}
              onReload={() => { setAlbumRevision(n => n + 1); loadMemorial() }}
              coverPhotoId={memorial.cover_photo_id}
              onSetCover={canEdit ? handleSetCover : undefined}
              refreshKey={memorial.updated_at}
              canEdit={canEdit}
            />
          </div>
        )}
        {mountedTabs.has('memories') && (
          <div style={{ display: activeTab === 'memories' ? 'block' : 'none' }}>
            <MemoryList key={id} active={activeTab === 'memories'} onConversation={memorial.allow_chat===false?undefined:()=>selectSection('chat')} memorialId={id} memorialName={memorialName(memorial)} onReload={loadMemorial} canEdit={canEdit} canModerate={isActualOwner} pendingMemories={pendingMemories} pendingLoading={pendingMemoriesLoading} onApprove={handleApproveMemory} onReject={handleRejectMemory} tourActive={showTour} showForm={composing && canEdit} setShowForm={setComposing} />
          </div>
        )}
        {mountedTabs.has('chat') && (
          <div style={{ display: activeTab === 'chat' ? 'block' : 'none' }}>
            <AvatarChat
              memorialId={id}
              coverPhotoId={memorial.cover_photo_id}
              memorialName={memorialName(memorial)}
              onAddMemory={canEdit ? () => selectSection('add') : undefined}
              disabled={memorial.allow_chat===false} voiceRequest={voice} allowFamily={memorial.allow_family_context}
              canManageVoice={isActualOwner}
              textOnly={!isActualOwner}
              portraitSettings={memorial.portrait_settings}
              onEditPortrait={canEdit ? openAvatarEditor : undefined}
            />
          </div>
        )}
        {mountedTabs.has('family') && (
          <div style={{ display: activeTab === 'family' ? 'block' : 'none' }}>
            <FamilyTree memorialId={id} canEdit={canEdit} refreshKey={JSON.stringify([albumRevision, memorial.cover_photo_id, memorial.portrait_settings])} />
          </div>
        )}
        {activeTab === 'timeline' && <LifeTimeline key={id} memorialId={id} />}
      </div>

      {portraitEditor && <PhotoPortraitEditor memorial={memorial} kind={portraitEditor.kind} initialMediaId={portraitEditor.mediaId} onClose={() => { setPortraitEditor(null); loadMemorial() }} onSaved={handlePortraitSaved} />}

      {sharing && (memorial.is_public || isOwner) && (
        <MemorialShare key={id} memorial={memorial} onClose={() => setSharing(false)}
          onAccess={isOwner ? ()=>navigate('/kin?tab=settings&source='+id) : undefined} />
      )}

      {showAccessPanel && (
        <MemorialDialog className="memorial-access" title={t('detail.access_title')}
          closeLabel={lang === 'ru' ? 'Закрыть' : 'Close'} onClose={() => setShowAccessPanel(false)}>
            {isActualOwner && <div className="kin-shortcut">
              <button type="button" className="btn btn-secondary" onClick={()=>navigate('/kin?tab=settings&source='+id)}>{lang==='ru'?'Приватность':'Find a memorial · visibility and code'}</button>
              <button type="button" className="btn btn-secondary" onClick={()=>navigate('/kin?tab=requests&source='+id)}>{lang==='ru'?'Центр обращений':'Family requests'}</button>
            </div>}
            {user?.is_service_owner && <section className="invite-form">
              <h4>{lang === 'ru' ? 'Администраторы сервиса' : 'Service administrators'}</h4>
              <p>{lang === 'ru' ? 'Администратор получает доступ ко всем мемориалам и функциям без тарифных лимитов. Только вы можете назначать и снимать эти права. Получатель должен зарегистрироваться и подтвердить почту.' : 'Administrators can access all memorials and features without plan limits. Only you can grant or revoke these rights. Recipients must register and verify their email.'}</p>
              <label htmlFor="site-admin-email">{lang === 'ru' ? 'Почта нового администратора' : 'New administrator email'}</label>
              <input id="site-admin-email" type="email" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} placeholder="family@example.com" disabled={adminBusy} />
              <button className="btn btn-primary" type="button" disabled={adminBusy || !adminEmail.trim()} onClick={() => handleAdminChange(adminEmail, true)}>{lang === 'ru' ? 'Назначить администратора' : 'Grant administrator rights'}</button>
              {siteAdmins.map((entry) => <div key={entry.email} style={{ marginTop: 10 }}>
                <span>{entry.email} {entry.is_service_owner ? (lang === 'ru' ? '— владелец сервиса' : '— service owner') : ''}</span>
                {!entry.is_service_owner && <button type="button" className="btn btn-secondary" disabled={adminBusy} onClick={() => handleAdminChange(entry.email, false)}>{lang === 'ru' ? 'Снять права администратора' : 'Revoke administrator rights'}</button>}
              </div>)}
              <hr />
              <h4>{lang === 'ru' ? 'Доступ только к этому мемориалу' : 'Access to this memorial only'}</h4>
            </section>}

            <div className="invite-form">
              <label htmlFor="access-email">{t('detail.access_email')}</label>
              <input
                type="email"
                id="access-email" value={accessGrantEmail}
                onChange={e => setAccessGrantEmail(e.target.value)}
                placeholder="user@example.com"
              />
              <label htmlFor="access-role">{t('detail.access_role')}</label>
              <select
                id="access-role" value={accessGrantRole}
                onChange={e => setAccessGrantRole(e.target.value)}
              >
                <option value="viewer">{t('detail.role_viewer')}</option>
                <option value="editor">{t('detail.role_editor')}</option>
              </select>
              <button
                className="btn btn-primary"
                onClick={handleGrantAccess}
                disabled={grantingAccess || !accessGrantEmail.trim()}
              >
                {grantingAccess ? t('detail.granting') : t('detail.grant_access')}
              </button>
              {accessError && <p className="error-message" style={{ marginTop: '8px' }}>{accessError}</p>}
            </div>

            {(pendingRequestsLoading || pendingRequests.length > 0) && (
              <div className="invite-list-section">
                <h4>{t('detail.access_requests')} {pendingRequests.length > 0 && `(${pendingRequests.length})`}</h4>
                {pendingRequestsLoading ? (
                  <p className="invite-list-empty">{t('detail.loading_short')}</p>
                ) : (
                  <ul className="invite-list">
                    {pendingRequests.map(req => (
                      <li key={req.id} className="invite-item" style={{ alignItems: 'flex-start', gap: '8px', flexWrap: 'wrap' }}>
                        <div style={{ flex: 1 }}>
                          <span className="invite-item-label">{req.user_email}</span>
                          <span style={{ color: '#888', fontSize: '12px', marginLeft: '6px' }}>
                            → {t(req.requested_role === 'editor' ? 'detail.role_editor' : 'detail.role_viewer')}
                          </span>
                          {req.message && (
                            <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#aaa' }}>{req.message}</p>
                          )}
                        </div>
                        <button
                          className="btn btn-primary"
                          style={{ fontSize: '12px', padding: '4px 10px' }}
                          onClick={() => handleApproveRequest(req.id)}
                        >
                          {t('detail.approve')}
                        </button>
                        <button
                          className="btn-revoke"
                          onClick={() => handleRejectRequest(req.id)}
                        >
                          {t('detail.reject')}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <OwnershipTransferPanel memorialId={id} isOwner={memorial.owner_id === user?.id} />
            <div className="invite-list-section">
              <h4>{t('detail.users_with_access')}</h4>
              {isActualOwner && <p className="form-hint">{lang === 'ru'
                ? 'Укажите, кем каждый человек приходится тому, о ком этот мемориал. После подтверждения почты родственник сам выберет обращение в настройках чата. По умолчанию оно нейтральное.'
                : 'Confirm how each person is related to the subject of this memorial. After verifying their email, each relative can choose a form of address in chat settings. The default is neutral.'}</p>}
              {accessListLoading ? (
                <p className="invite-list-empty">{t('detail.loading_short')}</p>
              ) : accessList.length === 0 ? (
                <p className="invite-list-empty">{t('detail.no_access_users')}</p>
              ) : (
                <ul className="invite-list">
                  {accessList.map(entry => (
                    <li key={entry.user_id} className="invite-item" style={{ alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span className="invite-item-label" style={{ flex: 1 }}>
                        {entry.user_email}
                        {entry.user_full_name && ` (${entry.user_full_name})`}
                      </span>
                      {isActualOwner && <select aria-label={`${lang === 'ru' ? 'Родство в чате' : 'Chat relationship'} · ${entry.user_email}`}
                        value={entry.chat_relation || ''} disabled={savingRelation}
                        onChange={event => setRelation(entry.user_id, event.target.value)}>
                        <option value="">{lang === 'ru' ? 'Нейтрально' : 'Neutral'}</option>
                        {Object.entries({daughter:'Дочь',son:'Сын',mother:'Мать',father:'Отец',wife:'Жена',husband:'Муж',
                          sister:'Сестра',brother:'Брат',granddaughter:'Внучка',grandson:'Внук'}).map(([key,title]) =>
                          <option key={key} value={key}>{lang === 'ru' ? title : key}</option>)}
                      </select>}
                      {entry.role === 'owner' ? (
                        <span style={{ color: '#888', fontSize: '13px' }}>{t('detail.owner')}</span>
                      ) : (
                        <select
                          value={entry.role}
                          onChange={e => handleUpdateAccessRole(entry.user_id, e.target.value)}
                          style={{ fontSize: '13px', padding: '2px 6px' }}
                        >
                          <option value="viewer">{t('detail.role_viewer')}</option>
                          <option value="editor">{t('detail.role_editor')}</option>
                        </select>
                      )}
                      {entry.role !== 'owner' && (
                        <button
                          className="btn-revoke"
                          onClick={() => handleRevokeAccess(entry.user_id)}
                        >
                          {t('detail.revoke')}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
        </MemorialDialog>
      )}

      {showInviteModal && (
        <div className="modal-overlay" onClick={() => setShowInviteModal(false)}>
          <div className="modal-content invite-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{t('detail.invite_title')}</h3>
              <button className="modal-close" onClick={() => setShowInviteModal(false)}>✕</button>
            </div>

            <div className="invite-form">
              <label>{t('detail.invite_name_label')}</label>
              <input
                type="text"
                value={inviteLabel}
                onChange={e => setInviteLabel(e.target.value)}
                placeholder={t('detail.invite_placeholder')}
              />
              <button
                className="btn btn-primary"
                onClick={handleCreateInvite}
                disabled={creatingInvite}
              >
                {creatingInvite ? t('detail.creating') : t('detail.create_link')}
              </button>
            </div>

            {createdInviteUrl && (
              <div className="invite-created">
                <p>{t('detail.link_created')}</p>
                <div className="invite-url-row">
                  <code className="invite-url">{createdInviteUrl}</code>
                  <button
                    className="btn-copy"
                    onClick={() => {
                      navigator.clipboard.writeText(createdInviteUrl)
                        .then(() => alert(t('detail.link_copied')))
                    }}
                  >
                    {t('detail.copy')}
                  </button>
                </div>
              </div>
            )}

            <div className="invite-list-section">
              <h4>{t('detail.active_links')}</h4>
              {inviteListLoading ? (
                <p className="invite-list-empty">{t('detail.loading_short')}</p>
              ) : inviteList.length === 0 ? (
                <p className="invite-list-empty">{t('detail.no_links')}</p>
              ) : (
                <ul className="invite-list">
                  {inviteList.map(inv => (
                    <li key={inv.token} className="invite-item">
                      <span className="invite-item-label">{inv.label || t('detail.no_name')}</span>
                      <span className="invite-item-uses">{t('detail.uses_count', { n: inv.uses_count })}</span>
                      <button
                        className="btn-revoke"
                        onClick={() => handleRevokeInvite(inv.token)}
                      >
                        {t('detail.revoke')}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {showTour && (
        <OnboardingTour
          onGoToTab={handleTabClick}
          onClose={() => setShowTour(false)}
        />
      )}
    </div>
  )
}

export default MemorialDetail
