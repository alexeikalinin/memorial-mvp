import axios from 'axios'
import { getVisitorId } from '../utils/visitorIdentity'

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api/v1'

/** URL для отображения медиа (картинки/видео). Учитывает VITE_API_URL для продакшена (Vercel + отдельный backend). */
export const getMediaUrl = (mediaId, thumbnail = null) => {
  if (!mediaId) return ''
  const base = API_BASE_URL
  return thumbnail ? `${base}/media/${mediaId}?thumbnail=${thumbnail}` : `${base}/media/${mediaId}`
}

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
})

// Добавляем Bearer token и текущий язык интерфейса (см. LanguageContext) к каждому запросу
apiClient.interceptors.request.use((config) => {
  let token, language = 'ru'
  try { token = localStorage.getItem('authToken'); language = localStorage.getItem('lang') || 'ru' } catch { /* Restricted browser storage. */ }
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  config.headers['X-Lang'] = language
  return config
})

// Interceptors для обработки ошибок
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    // Логируем ошибку, но не показываем весь traceback пользователю
    if (error.response?.data) {
      const errorData = error.response.data
      // Если это детальная ошибка с traceback, извлекаем только сообщение
      if (typeof errorData === 'string' && errorData.includes('Traceback')) {
        // Извлекаем последнюю строку с ошибкой
        const lines = errorData.split('\n')
        const lastError = lines.find(line => 
          line.includes('Error') || line.includes('Exception') || line.includes('Connection')
        )
        if (lastError) {
          console.error('API Error:', lastError)
        } else {
          console.error('API Error:', errorData.substring(0, 200))
        }
      } else {
        console.error('API Error:', errorData)
      }
    } else {
      console.error('API Error:', error.message)
    }
    return Promise.reject(error)
  }
)

export default apiClient

export const authAPI = {
  register:             (data)    => apiClient.post('/auth/register', data),
  login:                (data)    => apiClient.post('/auth/login', data),
  me:                   ()        => apiClient.get('/auth/me'),
  markIntroSeen:        ()        => apiClient.post('/auth/me/intro-seen', null, { timeout: 2500 }),
  verifyEmail:          (token)   => apiClient.post(`/auth/verify-email?token=${token}`),
  resendVerification:   ()        => apiClient.post('/auth/resend-verification'),
  requestPasswordReset: (email)   => apiClient.post('/auth/password-reset', { email }),
  confirmPasswordReset: (token, new_password) =>
    apiClient.post('/auth/password-reset/confirm', { token, new_password }),
}

// API методы
export const memorialsAPI = {
  list: (language = null, personal = false) => apiClient.get('/memorials/', { params: { language, personal } }),
  listDemo: () => apiClient.get('/memorials/demo'),
  create: (data) => apiClient.post('/memorials/', data),
  get: (id) => apiClient.get(`/memorials/${id}`),
  update: (id, data) => apiClient.patch(`/memorials/${id}`, data),
  delete: (id) => apiClient.delete(`/memorials/${id}`),
  getQR: (id) => apiClient.get(`/memorials/${id}/qr`, { responseType: 'blob' }),
  uploadMedia: (memorialId, file) => {
    const formData = new FormData()
    formData.append('file', file)
    return apiClient.post(`/memorials/${memorialId}/media/upload`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
  getMedia: (memorialId) => apiClient.get(`/memorials/${memorialId}/media`),
  deleteMedia: (memorialId, mediaId) => apiClient.delete(`/memorials/${memorialId}/media/${mediaId}`),
  createMemory: (memorialId, data, inviteToken = null) =>
    apiClient.post(
      `/memorials/${memorialId}/memories`,
      data,
      inviteToken ? { params: { invite_token: inviteToken } } : {}
    ),
  updateMemory: (memorialId, memoryId, data) =>
    apiClient.patch(`/memorials/${memorialId}/memories/${memoryId}`, data),
  deleteMemory: (memorialId, memoryId) =>
    apiClient.delete(`/memorials/${memorialId}/memories/${memoryId}`),
  getMemories: (memorialId, q = null) =>
    apiClient.get(`/memorials/${memorialId}/memories`, q ? { params: { q } } : {}),
  submitPublicMemory: (memorialId, data) =>
    apiClient.post(`/memorials/${memorialId}/memories/public`, data),
  getPendingMemories: (memorialId) =>
    apiClient.get(`/memorials/${memorialId}/memories/pending`),
  approveMemory: (memorialId, memoryId) =>
    apiClient.post(`/memorials/${memorialId}/memories/${memoryId}/approve`),
  rejectMemory: (memorialId, memoryId) =>
    apiClient.post(`/memorials/${memorialId}/memories/${memoryId}/reject`),
  setPortrait: (memorialId, kind, mediaId, crop) =>
    apiClient.patch(`/memorials/${memorialId}/portraits/${kind}`, { media_id: mediaId, crop }),
  setCover: (memorialId, mediaId) =>
    apiClient.patch(`/memorials/${memorialId}/cover`, { media_id: mediaId }),
  getTimeline: (memorialId) =>
    apiClient.get(`/memorials/${memorialId}/timeline`),
}

export const aiAPI = {
  animatePhoto: (data) => apiClient.post('/ai/photo/animate', data),
  getAnimationStatus: (data) => apiClient.post('/ai/animation/status', data),
  chat: (data) => {
    const guestId = getVisitorId('guestChatId')
    const { invite_token, ...body } = data
    return apiClient.post('/ai/avatar/chat', body, { params: { guest_id: guestId, invite_token } })
  },
  syncFamilyMemories: (memorialId, dryRun = false) =>
    apiClient.post(`/ai/family/sync-memories/${memorialId}?dry_run=${dryRun}`),
  transcribe: (audioFile, language = 'ru', { memorialId, inviteToken } = {}) => {
    const formData = new FormData()
    formData.append('audio_file', audioFile)
    formData.append('language', language)
    if (memorialId) formData.append('memorial_id', memorialId)
    if (inviteToken) formData.append('invite_token', inviteToken)
    return apiClient.post('/ai/transcribe', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
  previewVoice: (memorialId, model, language) => apiClient.post(`/ai/voice/preview`, null, { params: { memorial_id: memorialId, model, language }, responseType: 'blob' }),
  selectVoiceModel: (memorialId, model) => apiClient.patch(`/ai/voice/model`, null, { params: { memorial_id: memorialId, model } }),
  prepareVoice: (memorialId, file) => {
    const formData = new FormData()
    formData.append('audio_file', file)
    return apiClient.post(`/ai/voice/prepare?memorial_id=${memorialId}`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }, responseType: 'blob',
    })
  },
  listVoiceVersions: (memorialId) => apiClient.get(`/ai/voice/versions?memorial_id=${memorialId}`),
  selectVoiceVersion: (memorialId, versionId) => apiClient.patch(`/ai/voice/versions/${versionId}/select?memorial_id=${memorialId}`),
  previewVoiceVersion: (memorialId, versionId, language) => apiClient.post(`/ai/voice/preview?memorial_id=${memorialId}&version_id=${versionId}&model=s2-pro&language=${language}`, null, { responseType: 'blob' }),
  uploadVoice: (memorialId, files, voiceName) => {
    const formData = new FormData()
    const fileList = Array.isArray(files) ? files : [files]
    fileList.forEach((file) => formData.append('audio_files', file))
    if (voiceName) {
      formData.append('voice_name', voiceName)
    }
    return apiClient.post(`/ai/voice/upload?memorial_id=${memorialId}`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },
  getTtsStatus: (memorialId) => apiClient.get('/ai/tts/status', { params: { memorial_id: memorialId } }),
  getElevenLabsQuota: () => apiClient.get('/ai/elevenlabs/quota'),
}

export const mediaAPI = {
  get: (mediaId, thumbnail = null) => {
    const params = thumbnail ? { thumbnail } : {}
    return apiClient.get(`/media/${mediaId}`, { params, responseType: 'blob' })
  },
  getInfo: (mediaId) => apiClient.get(`/media/${mediaId}/info`),
}

export const embeddingsAPI = {
  recreateMemory: (memoryId) =>
    apiClient.post(`/embeddings/memories/${memoryId}/recreate`),
  recreateAll: (memorialId) =>
    apiClient.post(`/embeddings/memorials/${memorialId}/recreate-all`),
  getStatus: (memorialId) =>
    apiClient.get(`/embeddings/memorials/${memorialId}/status`),
}

export const invitesAPI = {
  create: (memorialId, data) =>
    apiClient.post(`/invites/memorials/${memorialId}/create`, data),
  list: (memorialId) =>
    apiClient.get(`/invites/memorials/${memorialId}/list`),
  validate: (token) =>
    apiClient.get(`/invites/validate/${token}`),
  revoke: (token) =>
    apiClient.delete(`/invites/${token}`),
}

export const accessAPI = {
  setChatRelation: (id, userId, relation) =>
    apiClient.put(`/memorials/${id}/access/${userId}/chat-relation`, { relation }),
  transfers: () => apiClient.get(`/memorials/ownership/transfers`),
  transfer: (id, data) => apiClient.post(`/memorials/${id}/ownership/transfer`, data),
  respondTransfer: (id, data) => apiClient.post(`/memorials/ownership/transfers/${id}/respond`, data),
  listAdmins: () => apiClient.get(`/memorials/administration/site-admins`),
  updateAdmin: (email, isAdmin) => apiClient.patch(`/memorials/administration/site-admins`, { email, is_admin: isAdmin }),
  list:           (memorialId) =>
    apiClient.get(`/memorials/${memorialId}/access`),
  grant:          (memorialId, data) =>
    apiClient.post(`/memorials/${memorialId}/access`, data),
  update:         (memorialId, userId, data) =>
    apiClient.patch(`/memorials/${memorialId}/access/${userId}`, data),
  revoke:         (memorialId, userId) =>
    apiClient.delete(`/memorials/${memorialId}/access/${userId}`),
  requestAccess:  (memorialId, data) =>
    apiClient.post(`/memorials/${memorialId}/access/request`, data),
  listRequests:   (memorialId) =>
    apiClient.get(`/memorials/${memorialId}/access/requests`),
  approveRequest: (memorialId, requestId) =>
    apiClient.post(`/memorials/${memorialId}/access/requests/${requestId}/approve`),
  rejectRequest:  (memorialId, requestId) =>
    apiClient.post(`/memorials/${memorialId}/access/requests/${requestId}/reject`),
}

export const familyAPI = {
  addCard: (mid, data) => apiClient.post(`/family/memorials/${mid}/cards`, data),
  updateCard: (id, data) => apiClient.patch(`/family/cards/${id}`, data),
  deleteCard: id => apiClient.delete(`/family/cards/${id}`),
  convertCard: id => apiClient.post(`/family/cards/${id}/convert`),
  treeSearch: (mid, q) => apiClient.get(`/family/memorials/${mid}/tree-search`, { params: { q } }),
  treePath: (mid, target) => apiClient.get(`/family/memorials/${mid}/full-tree`, { params: { target, branch:true, cards:true } }),
  searchMemorials: (q) => apiClient.get(`/family/search`, { params: { q, mine: true } }),
  getRequests: () => apiClient.get(`/family/requests`),
  respondRequest: (id, data) => apiClient.post(`/family/requests/${id}/respond`, data),
  cancelRequest: (id) => apiClient.delete(`/family/requests/${id}`),
  createRelationship: (memorialId, data) =>
    apiClient.post(`/family/memorials/${memorialId}/relationships`, data),
  getRelationships: (memorialId, relationshipType = null) => {
    const params = relationshipType ? { relationship_type: relationshipType } : {}
    return apiClient.get(`/family/memorials/${memorialId}/relationships`, { params })
  },
  updateRelationship: (relationshipId, data) =>
    apiClient.patch(`/family/relationships/${relationshipId}`, data),
  deleteRelationship: (relationshipId) =>
    apiClient.delete(`/family/relationships/${relationshipId}`),
  getFamilyTree: (memorialId, maxDepth = 3) =>
    apiClient.get(`/family/memorials/${memorialId}/tree`, { params: { max_depth: maxDepth } }),
  getFullTree: (memorialId, maxDepth = 6, branch = false) =>
    apiClient.get(`/family/memorials/${memorialId}/full-tree`, { params: { max_depth: maxDepth, branch, cards: branch } }),
  getHiddenConnections: (memorialId, maxDepth = 6) =>
    apiClient.get(`/family/memorials/${memorialId}/hidden-connections`, { params: { max_depth: maxDepth } }),
  getNetworkClusters: (memorialId) =>
    apiClient.get(`/family/memorials/${memorialId}/network-clusters`),
}


export const billingAPI = {
  usage: () => apiClient.get('/billing/usage'),
  checkout: (data) => apiClient.post('/billing/checkout', data),
}
