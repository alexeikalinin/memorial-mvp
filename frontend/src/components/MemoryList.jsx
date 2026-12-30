import { useVisibleRefresh } from '../utils/useVisibleRefresh'
import StoryAudio from './StoryAudio'
import useStoryDraft from './useStoryDraft'
import {GUEST_ANSWERS_ENABLED} from '../config/guestAnswers'
import { createAudioRecorder, recordingBlob, recordingFile, releaseRecorder } from '../utils/audioRecording'
import { useState, useEffect, useRef, useCallback } from 'react'
import { memorialsAPI, aiAPI, invitesAPI } from '../api/client'
import { buildContributeInviteUrl } from '../utils/inviteUrl'
import { useLanguage } from '../contexts/LanguageContext'
import './MemoryList.css'
import FeaturedAnswers from './FeaturedAnswers'

function formatApiDetail(err) {
  const d = err.response?.data?.detail
  if (!d) return err.message || ''
  if (typeof d === 'string') return d
  if (Array.isArray(d)) {
    return d.map((x) => (typeof x === 'object' && x?.msg ? x.msg : String(x))).join('; ')
  }
  return String(d)
}

function MemoryList({ memorialId, memorialName, onReload, canEdit = true, canModerate = false, pendingMemories = [], pendingLoading = false, onApprove, onReject, tourActive, showForm, setShowForm, active, onConversation }) {
  const { lang, t } = useLanguage()
  const locale = lang === 'en' ? 'en-US' : 'ru-RU'
  const [showPending, setShowPending] = useState(false)
  const [moderating, setModerating] = useState(null)
  const [memories, setMemories] = useState([])
  const [savedAnswers, setSavedAnswers] = useState([])
  const [audioMemoryId, setAudioMemoryId] = useState(null)
  const [toolsOpen, setToolsOpen] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [editFormData, setEditFormData] = useState({ title: '', content: '', event_date: '' })
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [sharePanel, setSharePanel] = useState(null)
  const [sharingLoading, setSharingLoading] = useState(false)
  const [inviteChat, setInviteChat] = useState(false)
  const [urlCopied, setUrlCopied] = useState(false)
  const [textCopied, setTextCopied] = useState(false)

  // Аудио-транскрипция
  const en = lang === 'en'
  const [voiceError, setVoiceError] = useState('')
  const [seconds, setSeconds] = useState(0)
  const [requesting, setRequesting] = useState(false)
  const [saved, setSaved] = useState(false)
  const requestId = useRef(0)
  const story = useRef(null)
  const [isRecording, setIsRecording] = useState(false)
  const [audioUrl, setAudioUrl] = useState(null)
  const [transcribing, setTranscribing] = useState(false)
  const draft = useStoryDraft(memorialId, showForm && active && canEdit, submitting || transcribing || requesting || isRecording)
  const {formData, setFormData, audioBlob, setAudioBlob, review, setReview} = draft
  const blocked = ['loading', 'loadError', 'conflict'].includes(draft.status)
  useEffect(() => {
    setAudioUrl(audioBlob ? URL.createObjectURL(audioBlob) : null)
  }, [audioBlob])
  const mediaRecorderRef = useRef(null)
  const chunksRef = useRef([])

  useEffect(() => () => {
    requestId.current++
    releaseRecorder(mediaRecorderRef.current)
  }, [])
  useEffect(() => {
    if (active && showForm) return
    requestId.current++
    setRequesting(false)
    if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop()
  }, [active, showForm])
  useEffect(() => {
    if (!isRecording) return
    const pauseCapture = () => {
      if (document.hidden && mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop()
    }
    document.addEventListener('visibilitychange', pauseCapture)
    const timer = setInterval(() => setSeconds(s => s + 1), 1000)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', pauseCapture)
    }
  }, [isRecording])
  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl) }, [audioUrl])

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchQuery), 300)
    return () => clearTimeout(timer)
  }, [searchQuery])

  const listVersion = useRef(0)
  const [refreshFailed, setRefreshFailed] = useState(false)
  const loadMemories = useCallback(async (q = '', background = false) => {
    const version = ++listVersion.current
    if (!background) setLoading(true)
    try {
      const response = await memorialsAPI.getMemories(memorialId, q || null)
      if (version !== listVersion.current) return
      setMemories(Array.isArray(response.data) ? response.data : [])
      setLoadError(null)
      setRefreshFailed(false)
    } catch (err) {
      if (version !== listVersion.current) return
      if (background && ![401, 403, 404].includes(err.response?.status)) {
        setRefreshFailed(true)
        return
      }
      setMemories([])
      setLoadError(err.response?.data?.detail || t('memoryList.network_error'))
    } finally {
      if (version === listVersion.current) setLoading(false)
    }
  }, [memorialId, t])

  useEffect(() => {
    if (active) loadMemories(debouncedQuery)
  }, [active, debouncedQuery, loadMemories])
  useVisibleRefresh(() => loadMemories(debouncedQuery, true), active)

  const startRecording = async () => {
    const attempt = ++requestId.current
    setRequesting(true)
    setVoiceError('')
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (attempt !== requestId.current) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      const recorder = createAudioRecorder(stream)
      chunksRef.current = []
      recorder.ondataavailable = e => chunksRef.current.push(e.data)
      recorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop())
        setIsRecording(false)
        mediaRecorderRef.current = null
        acceptAudio(recordingBlob(chunksRef.current, recorder))
      }
      recorder.start()
      mediaRecorderRef.current = recorder
      setSeconds(0)
      setIsRecording(true)
    } catch {
      stream?.getTracks().forEach(track => track.stop())
      if (attempt === requestId.current) setVoiceError(en ? 'Allow microphone access, choose a recording or type below.' : 'Разрешите доступ к микрофону, выберите готовую запись или напишите историю ниже.')
    } finally {
      if (attempt === requestId.current) setRequesting(false)
    }
  }

  const acceptAudio = file => {
    if (!file) return
    if (!file.size || file.size > 25 * 1024 * 1024) {
      setVoiceError(en ? 'Choose a non-empty recording up to 25 MB.' : 'Нужна непустая запись размером до 25 МБ.')
      return
    }
    setVoiceError('')
    setReview(false)
    setAudioBlob(file)
  }

  const resetAudio = () => {
    setReview(false)
    setAudioBlob(null)
    setVoiceError('')
  }

  const handleTranscribe = async () => {
    if (!audioBlob || transcribing) return
    setTranscribing(true)
    setVoiceError('')
    try {
      const file = audioBlob instanceof File ? audioBlob : recordingFile(audioBlob)
      const response = await aiAPI.transcribe(file, lang, { memorialId })
      const text = response.data.text?.trim()
      if (!text) throw new Error('Empty transcript')
      setFormData(prev => ({ ...prev, content: [prev.content, text].filter(Boolean).join('\n\n') }))
      setReview(true)
      requestAnimationFrame(() => story.current?.scrollIntoView({ block: 'center' }))
    } catch {
      setVoiceError(en ? 'Could not recognize speech. Try again or choose another recording.' : 'Не удалось распознать речь. Повторите попытку или выберите другую запись.')
    } finally {
      setTranscribing(false)
    }
  }

  const handleShareInvite = async () => {
    setSharingLoading(true)
    try {
      const permissions = { add_memories: true, chat: inviteChat, view_media: false }
      const existing = await invitesAPI.list(memorialId)
      const reusable = existing.data.find(item => (!item.expires_at || new Date(item.expires_at) > new Date()) && item.permissions?.add_memories === true && Boolean(item.permissions?.chat) === inviteChat && !item.permissions?.view_media)
      const res = reusable ? { data: reusable } : await invitesAPI.create(memorialId, { expires_days: 30, permissions })
      const url = buildContributeInviteUrl(res.data.token) || res.data.invite_url
      const fallbackName = t('memoryList.anonymous_person')
      const text = t('memoryList.invite_sms', { name: memorialName || fallbackName, url })
      setSharePanel({ url, text, token: res.data.token, expiresAt: res.data.expires_at })
      setUrlCopied(false)
      setTextCopied(false)
    } catch (err) {
      const msg = formatApiDetail(err)
      alert(msg || t('memoryList.invite_link_error'))
    } finally {
      setSharingLoading(false)
    }
  }

  const handleCopyUrl = async () => {
    await navigator.clipboard.writeText(sharePanel.url)
    setUrlCopied(true)
    setTimeout(() => setUrlCopied(false), 2000)
  }

  const handleCopyText = async () => {
    await navigator.clipboard.writeText(sharePanel.text)
    setTextCopied(true)
    setTimeout(() => setTextCopied(false), 2000)
  }

  const handleNativeShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: t('memoryList.native_share_title', {
            name: memorialName || t('memoryList.anonymous_person'),
          }),
          text: sharePanel.text,
          url: sharePanel.url,
        })
      } else {
        await handleCopyText()
      }
    } catch (err) {
      if (err.name !== 'AbortError') alert(t('memoryList.share_error'))
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (blocked || submitting || isRecording || requesting || transcribing || !formData.content.trim()) return
    setSubmitting(true)
    try {
      const revision = await draft.save()
      const submitData = {
        ...formData, draft_revision: revision,
        event_date: formData.event_date ? `${formData.event_date}T00:00:00Z` : null,
      }
      await memorialsAPI.createMemory(memorialId, submitData)
      draft.reset()
      setSearchQuery('')
      setShowForm(false)
      setSaved(true)
      setReview(false)
      await loadMemories(debouncedQuery)
      if (onReload) onReload()
    } catch (err) {
      if (err.response?.status === 409) draft.markConflict()
      else alert(t('memoryList.submit_error_add'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="memory-list">
      {saved && !showForm && <div className="story-saved" role="status">
        <span>{en ? 'Memory saved' : 'Воспоминание сохранено'}</span>
        <button type="button" className="btn btn-primary" onClick={onConversation}>{en ? 'Ask AI about the stories' : 'Спросить ИИ о воспоминаниях'}</button>
      </div>}
      {showForm && (
        <form onSubmit={handleSubmit} className="memory-form">
          <div className="draft-info" role="status">
            {draft.status === 'loading' ? (en ? 'Checking for a draft…' : 'Ищем ваш черновик…')
              : draft.status === 'loadError' ? (en ? 'Cannot load your draft.' : 'Не удалось открыть ваш черновик.')
              : draft.status === 'conflict' ? (en ? 'Another device changed this story. Copy your text before opening the other version.' : 'История изменена на другом устройстве. Скопируйте свой текст, прежде чем открыть другую версию.')
              : draft.status === 'error' ? (en ? 'Draft not saved. Keep this page open.' : 'Черновик не сохранился. Не закрывайте страницу.')
              : draft.status === 'format' ? (en ? 'Choose another audio file.' : 'Формат записи не поддерживается. Выберите другой файл.')
              : draft.dirty || draft.status === 'saving' ? (en ? 'Saving draft…' : 'Сохраняем черновик…')
              : draft.version ? (en ? 'Personal draft saved. Continue on another device with the same account.' : 'Черновик сохранён. Чтобы продолжить на другом устройстве, войдите в тот же аккаунт и нажмите «Добавить воспоминание».')
              : (en ? 'Your private draft and recording will be saved automatically.' : 'Черновик и запись голоса сохраняются автоматически. Пока их видите только вы.')}
            {draft.status === 'loadError' && <button type="button" onClick={draft.reload}>{en ? 'Retry' : 'Повторить'}</button>}
            {draft.status === 'error' && <button type="button" onClick={draft.retry}>{en ? 'Retry' : 'Повторить'}</button>}
            {draft.status === 'conflict' && <>
              <textarea aria-label={en ? 'Your local text' : 'Ваш текст'} readOnly value={formData.content}/>
              {audioUrl && <a href={audioUrl} download={recordingFile(audioBlob).name}>{en ? 'Download local audio' : 'Скачать свою запись'}</a>}
              <button type="button" onClick={draft.reload}>{en ? 'Open saved version' : 'Открыть сохранённую версию'}</button>
            </>}
          </div>
          <fieldset disabled={blocked || submitting} className="draft-fields">
          <section className="story-recorder">
            <h3>{en ? 'Tell a story or write it below' : 'Расскажите историю или напишите её ниже'}</h3>
            {!audioBlob ? <>
              <p>{en ? 'For example, what did you enjoy doing together?' : 'Например, что вы любили делать вместе?'}</p>
              {isRecording ? <button className="btn recording-stop" type="button" onClick={() => mediaRecorderRef.current?.stop()}>
                {en ? 'Stop recording' : 'Остановить запись'} · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
              </button> : <div className="story-buttons">
                <button type="button" className="btn btn-primary" disabled={requesting || submitting} onClick={startRecording}>
                  {requesting ? (en ? 'Allow microphone access' : 'Разрешите доступ к микрофону') : (en ? 'Start recording' : 'Начать запись')}
                </button>
                <label className="story-upload">{en ? 'Choose audio' : 'Выбрать аудиофайл'}
                  <input type="file" accept="audio/*,.m4a,.mp4,.webm" disabled={requesting || submitting}
                    onChange={e => { acceptAudio(e.target.files[0]); e.target.value = '' }} />
                </label>
              </div>}
            </> : <>
              <audio controls src={audioUrl} />
              <p>{en ? 'The original will be available to you and the page owner. Remove it to save only text.' : 'Оригинал сможете слушать вы и владелец страницы. Чтобы оставить только текст, уберите запись перед сохранением.'}</p>
              <div className="story-buttons">
                {!review && <button type="button" className="btn btn-primary" onClick={handleTranscribe} disabled={transcribing}>
                  {transcribing ? t('memoryList.transcribing') : (en ? 'Turn into text' : 'Перевести в текст')}
                </button>}
                <button type="button" className="btn btn-secondary" disabled={transcribing} onClick={resetAudio}>{en ? 'Discard recording' : 'Убрать запись'}</button>
              </div>
            </>}
            {voiceError && <p role="alert">{voiceError}</p>}
            {review && <p role="status">{en ? 'Review the text below before saving.' : 'Проверьте текст ниже и нажмите «Сохранить».'}</p>}
          </section>
          <div className="form-group">
            <label htmlFor="content">{t('memoryList.memory_text_label')}</label>
            <textarea
              id="content" ref={story}
              value={formData.content}
              onChange={(e) =>
                setFormData({ ...formData, content: e.target.value })
              }
              rows="5"
              required
              placeholder={t('memoryList.memory_content_ph')}
            />
          </div>

          <details className="story-options">
            <summary>{en ? 'Add a title or date' : 'Добавить название или дату'}</summary>
          <div className="form-group">
            <label htmlFor="title">{t('memoryList.title_optional')}</label>
            <input
              type="text"
              id="title"
              value={formData.title}
              onChange={(e) =>
                setFormData({ ...formData, title: e.target.value })
              }
              placeholder={t('memoryList.short_title_ph')}
            />
          </div>
          <div className="form-group">
            <label htmlFor="event_date">{t('memoryList.when_optional')}</label>
            <input
              type="date"
              id="event_date"
              value={formData.event_date}
              onChange={(e) =>
                setFormData({ ...formData, event_date: e.target.value })
              }
            />
          </div>
          </details>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={submitting || requesting || isRecording || transcribing || !formData.content.trim()}
          >
            {submitting ? t('memoryList.saving') : t('memoryList.save')}
          </button>
          <button type="button" className="btn btn-secondary" disabled={transcribing || isRecording || requesting}
            onClick={async () => { try { await draft.save(); setShowForm(false) } catch { /* status above */ } }}>
            {en ? 'Continue later' : 'Продолжить позже'}
          </button>
          {(draft.version || draft.dirty) && <button type="button" className="discard-story" disabled={transcribing || isRecording || requesting}
            onClick={() => { if (confirm(en ? 'Delete this draft and recording on all devices?' : 'Удалить этот черновик и запись со всех устройств?')) draft.discard() }}>
            {en ? 'Delete draft' : 'Удалить черновик'}
          </button>}
          </fieldset>
        </form>
      )}

      <div className="memory-header">
        <h2>{t('memoryList.title')}</h2>
        <div className="memory-header-actions">
          {canModerate && <button className="btn btn-secondary" onClick={() => setShowPending(!showPending)}>
            {t('memoryList.pending_requests')} ({pendingMemories.length})
          </button>}
          {canEdit && (!showForm || tourActive) && (
            <button
              className="btn btn-primary"
              data-tour="memories-add"
              onClick={() => {
                setShowForm(!showForm)
                requestAnimationFrame(() => document.querySelector('.memory-form')?.scrollIntoView())
              }}
            >
              {showForm ? t('common.cancel') : t('memoryList.add_memory')}
            </button>
          )}
        </div>
      </div>

      {canModerate && <details className="memory-more memory-management" open={toolsOpen || tourActive}
        onToggle={e => { if (!tourActive) setToolsOpen(e.currentTarget.open) }}>
        <summary>{lang === 'en' ? 'Invitations and archive settings' : 'Приглашения и настройки архива'}</summary>
        <div className="memory-header-actions">
          {canModerate && <label><input type="checkbox" checked={inviteChat} onChange={e => setInviteChat(e.target.checked)} /> {lang === 'en' ? 'Include 5 chat questions' : 'Пригласить также в чат · 5 вопросов'}</label>}
          {canModerate && <button
            className="btn btn-share"
            data-tour="memories-invite"
            onClick={handleShareInvite}
            disabled={sharingLoading}
          >
            {sharingLoading ? t('memoryList.invite_loading') : `🔗 ${t('memoryList.invite_friend')}`}
          </button>}
        </div>
      {canModerate && <FeaturedAnswers memorialId={memorialId} owner onLoaded={setSavedAnswers} />}
      {canModerate && <details className="featured-answers"><summary>{lang === 'en' ? 'Linked family memories' : 'Связанные воспоминания семьи'}</summary>
        <p>{lang === 'en' ? 'Use this to add shared family stories to relatives’ own archives. AI finds mentions of linked relatives in this memorial’s memories and creates related entries on pages where you can edit. It runs only after confirmation.' : 'Используйте, если хотите дополнить личные архивы родственников общими семейными историями. ИИ находит упоминания связанных родственников в воспоминаниях этого мемориала и создаёт связанные записи на страницах, где вы можете редактировать. Запускается после подтверждения.'}</p>
        <details><summary>{lang === 'en' ? 'Example: what will be created' : 'Пример: что появится в архиве'}</summary><p>{lang === 'en' ? 'Svetlana has a memory: “Larisa and I visited our grandmother every summer.” Run this on Svetlana’s page: AI can create a separate memory about the shared visits on Larisa’s page. The original stays with Svetlana.' : 'У Светланы записано: «Мы с Ларисой каждое лето ездили к бабушке». Запустите операцию на странице Светланы: ИИ может создать на странице Ларисы отдельное воспоминание об этих совместных поездках. Исходная запись сохранится у Светланы.'}</p><p>{lang === 'en' ? 'Review the new entries: AI prepares their text. Later edits to the original do not automatically update them. This operation is optional for family search in the chat.' : 'Проверьте новые записи: их текст формирует ИИ. Последующие изменения исходной истории автоматически в них не переносятся. Для семейного поиска в чате запускать эту операцию необязательно.'}</p></details>
        <button type="button" className="btn btn-secondary" disabled={syncing} onClick={async () => {
          if (!confirm(t('chat.sync_confirm'))) return
          setSyncing(true)
          try { const { data } = await aiAPI.syncFamilyMemories(memorialId); alert(t('chat.sync_done', { created: String(data.created), skipped: String(data.skipped) })); await loadMemories(debouncedQuery); onReload?.() }
          catch (err) { alert(err.response?.data?.detail || t('chat.sync_error')) }
          finally { setSyncing(false) }
        }}>{syncing ? t('chat.syncing') : (lang === 'en' ? 'Find and create linked memories' : 'Найти и создать связанные воспоминания')}</button>
      </details>}

      </details>}

      {canModerate && showPending && <section className="pending-memories" aria-label={t('memoryList.pending_requests')}>
        <p>{t('memoryList.pending_help')}</p>
        {pendingLoading ? <p>{t('common.loading')}</p> : pendingMemories.length === 0 ? <p>{t('memoryList.pending_empty')}</p> : pendingMemories.map(memory => <article className="memory-card" key={memory.id}>
          <h3>{memory.title || t('memoryList.pending_short')}</h3>
          {memory.contributor_name && <p>{memory.contributor_name}</p>}
          <p style={{ whiteSpace: 'pre-wrap' }}>{memory.content}</p>
          <StoryAudio memory={memory} en={en}/>
          <div className="memory-header-actions">
            <button className="btn btn-primary" disabled={moderating !== null} onClick={async () => {
              setModerating(memory.id)
              try { await onApprove(memory.id); await loadMemories(debouncedQuery); onReload?.() } finally { setModerating(null) }
            }}>{t('detail.approve')}</button>
            <button className="btn btn-secondary" disabled={moderating !== null} onClick={async () => {
              setModerating(memory.id)
              try { await onReject(memory.id) } finally { setModerating(null) }
            }}>{t('detail.reject')}</button>
          </div>
        </article>)}
      </section>}

      {sharePanel && (
        <div className="share-panel">
          <div className="share-panel-header">
            <span>
              {memorialName
                ? t('memoryList.share_heading', {
                    name:
                      memorialName,
                  })
                : t('memoryList.share_heading_no_name')}
            </span>
            <button className="share-panel-close" onClick={() => setSharePanel(null)}>✕</button>
          </div>
          <p>{lang === 'en' ? 'Anyone with this link can contribute. New stories require approval.' : 'По этой ссылке можно добавлять истории без регистрации. Новые воспоминания требуют одобрения.'}</p>
          <div className="share-url-row">
            <span className="share-url-text">{sharePanel.url}</span>
            <button className="btn btn-copy" onClick={handleCopyUrl}>
              {urlCopied ? t('memoryList.copied') : t('memoryList.copy')}
            </button>
          </div>
          <button type="button" className="btn btn-secondary" disabled={sharingLoading} onClick={async () => {
            setSharingLoading(true)
            try { await invitesAPI.revoke(sharePanel.token); setSharePanel(null) }
            catch (err) { alert(formatApiDetail(err)) }
            finally { setSharingLoading(false) }
          }}>{lang === 'en' ? 'Disable invitation link' : 'Отключить эту ссылку'}</button>
          <div className="share-message-section">
            <p className="share-message-label">{t('memoryList.or_ready_message')}</p>
            <p className="share-message-text">«{sharePanel.text}»</p>
            <div className="share-actions">
              <button className="btn btn-copy" onClick={handleCopyText}>
                {textCopied ? t('memoryList.copied') : t('memoryList.copy_text')}
              </button>
              <button className="btn btn-primary" onClick={handleNativeShare}>
                {t('memoryList.share')}
              </button>
            </div>
          </div>
        </div>
      )}

      <button type="button" className="hub-pill" disabled={loading} onClick={() => loadMemories(debouncedQuery)}>
        {en ? 'Refresh' : 'Обновить'}
      </button>
      {refreshFailed && <p role="status">{en ? 'Showing the last loaded stories. Retry when online.' : 'Показаны ранее загруженные воспоминания. Повторите обновление при подключении к сети.'}</p>}
      <div className="memory-search">
        <input
          type="text"
          placeholder={t('memoryList.search_placeholder')}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="search-input"
        />
        {searchQuery && (
          <button className="search-clear" onClick={() => setSearchQuery('')}>✕</button>
        )}
      </div>
      {searchQuery && !loading && (
        <p className="search-results-count">
          {t('memoryList.found_count', { n: String(memories.length) })}
        </p>
      )}

      {loading && <div className="loading">{t('memoryList.loading')}</div>}

      {!loading && loadError ? (
        <div className="empty-state load-error">
          <p>{t('memoryList.load_failed')}</p>
          <p className="hint">{loadError}</p>
          <button type="button" className="btn-retry" onClick={() => loadMemories(debouncedQuery)}>
            {t('memoryList.retry')}
          </button>
        </div>
      ) : !loading && memories.length === 0 ? (
        <div className="empty-state">
          {searchQuery ? (
            <p>{t('memoryList.empty_search', { q: searchQuery })}</p>
          ) : (
            <>
              <p>{t('memoryList.empty_none')}</p>
              <p className="hint">
                {t('memoryList.empty_hint')}
              </p>
            </>
          )}
        </div>
      ) : !loading && (
        <div className="memories">
          {memories.map((memory) => (
            <div key={memory.id} className="memory-card">
              {editingId === memory.id ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault()
                    setSubmitting(true)
                    try {
                      const submitData = {
                        ...editFormData,
                        event_date: editFormData.event_date ? `${editFormData.event_date}T00:00:00Z` : null,
                      }
                      await memorialsAPI.updateMemory(memorialId, memory.id, submitData)
                      setEditingId(null)
                      setEditFormData({ title: '', content: '', event_date: '' })
                      await loadMemories(debouncedQuery)
                      if (onReload) onReload()
                    } catch (err) {
                      alert(err.response?.data?.detail || t('memoryList.submit_error_update'))
                    } finally {
                      setSubmitting(false)
                    }
                  }}
                  className="memory-edit-form"
                >
                  <div className="form-group">
                    <label htmlFor={`edit-title-${memory.id}`}>{t('memoryList.edit_title_label')}</label>
                    <input
                      type="text"
                      id={`edit-title-${memory.id}`}
                      value={editFormData.title}
                      onChange={(e) =>
                        setEditFormData({ ...editFormData, title: e.target.value })
                      }
                      placeholder={t('memoryList.short_title_ph')}
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor={`edit-content-${memory.id}`}>{t('memoryList.edit_content_label')}</label>
                    <textarea
                      id={`edit-content-${memory.id}`}
                      value={editFormData.content}
                      onChange={(e) =>
                        setEditFormData({ ...editFormData, content: e.target.value })
                      }
                      rows="6"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor={`edit-event-date-${memory.id}`}>{t('memoryList.edit_when')}</label>
                    <input
                      type="date"
                      id={`edit-event-date-${memory.id}`}
                      value={editFormData.event_date}
                      onChange={(e) =>
                        setEditFormData({ ...editFormData, event_date: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-actions">
                    <button type="submit" className="btn btn-primary" disabled={submitting}>
                      {submitting ? t('memoryList.saving') : t('memoryList.save')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        setEditingId(null)
                        setEditFormData({ title: '', content: '' })
                      }}
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  {memory.title && <h3>{memory.title}</h3>}
                  {GUEST_ANSWERS_ENABLED && canModerate && savedAnswers.some(row => !row.stale && row.audio_variants.length && row.source_memory_ids.includes(memory.id)) && <button type="button" className="btn btn-secondary" aria-expanded={audioMemoryId === memory.id} onClick={() => setAudioMemoryId(audioMemoryId === memory.id ? null : memory.id)}>{lang === 'en' ? 'Saved audio answers' : 'Есть озвученные ответы'} · {savedAnswers.filter(row => !row.stale && row.audio_variants.length && row.source_memory_ids.includes(memory.id)).length}</button>}
                  {canModerate && audioMemoryId === memory.id && <FeaturedAnswers memorialId={memorialId} owner memoryId={memory.id} />}
                  <p className="memory-content">{memory.content}</p>
                  <StoryAudio memory={memory} en={en}/>
                  {canModerate && memory.contributor_name && (
                    <p className="memory-contributor">{t('memoryList.contributor', { name: memory.contributor_name })}</p>
                  )}
                  <div className="memory-meta">
                    {memory.event_date && (
                      <span className="event-date">
                        {new Date(memory.event_date).toLocaleDateString(locale, {
                          year: 'numeric',
                          month: 'long',
                        })}
                      </span>
                    )}
                    <span>
                      {t('memoryList.added')}{' '}
                      {new Date(memory.created_at).toLocaleDateString(locale)}
                    </span>
                    {canEdit && (
                    <div className="memory-actions">
                      <button
                        className="btn-edit"
                        onClick={() => {
                          setEditingId(memory.id)
                          setEditFormData({
                            title: memory.title || '',
                            content: memory.content,
                            event_date: memory.event_date
                              ? new Date(memory.event_date).toISOString().split('T')[0]
                              : '',
                          })
                        }}
                      >
                        ✏️ {t('memoryList.edit')}
                      </button>
                      <button
                        className="btn-delete"
                        onClick={async () => {
                          if (confirm(t('memoryList.confirm_delete'))) {
                            try {
                              await memorialsAPI.deleteMemory(memorialId, memory.id)
                              await loadMemories(debouncedQuery)
                              if (onReload) onReload()
                            } catch (err) {
                              alert(err.response?.data?.detail || t('memoryList.delete_error'))
                            }
                          }
                        }}
                      >
                        🗑️ {t('memoryList.delete_memory')}
                      </button>
                    </div>
                    )}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default MemoryList

