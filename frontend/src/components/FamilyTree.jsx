import {memorialName} from '../utils/memorialName'
import RelationshipTypeSelect from './RelationshipTypeSelect'
import {choiceLabel,prepareRelativeGender} from '../utils/relationshipChoices'
import { selectedKinshipLabels, kinshipName } from '../utils/familyTreeKinship.js'
import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLanguage } from '../contexts/LanguageContext'
import api, { familyAPI, memorialsAPI } from '../api/client'
import { getSelectedFamilyNode, getSelectedFamilyRelations } from '../utils/familyTreeSelection.js'
import './FamilyTree.css'
import { mergeBranch } from '../utils/familyOak'
import FamilyOak from './FamilyOak'
import ApiMediaImage from './ApiMediaImage'

const sid = (id) => String(id)
const getInitials = name => name?.split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'

export default function FamilyTree({ memorialId, canEdit = false, refreshKey }) {
  const navigate  = useNavigate()
  const { t, lang } = useLanguage()
  const text = (ru, en) => lang === 'en' ? en : ru

  const [savedLayout, setSavedLayout] = useState(null)
  const [memorialTitle, setMemorialTitle] = useState('')
  const [graphData,    setGraphData]    = useState(null)
  const [relationships, setRelationships] = useState([])
  const [loading,      setLoading]      = useState(true)

  const [showAddForm,        setShowAddForm]        = useState(false)
  const [formData,           setFormData]           = useState({ related_memorial_id: '', relationship_type: '', custom_label: '', notes: '', nickname_for_visitor: '' })
  const [availableMemorials, setAvailableMemorials] = useState([])
  const [selectedId, setSelectedId] = useState(null)
  const [selectedEditable, setSelectedEditable] = useState({ id: null, allowed: false })
  const [searchQuery, setSearchQuery] = useState('')
  const [searchLoading, setSearchLoading] = useState(false)
  const [relationGender, setRelationGender] = useState('')
  const [flowMode, setFlowMode] = useState('existing')
  const [livingConsent, setLivingConsent] = useState(false)
  const [duplicates,setDuplicates]=useState([])
  const [allowDuplicate,setAllowDuplicate]=useState(false)
  const [newPerson, setNewPerson] = useState({ name: '', birth_date: '', death_date: '', living: false, gender: '' })
  useEffect(()=>{setDuplicates([]);setAllowDuplicate(false)},[newPerson,flowMode])
  const [createdPerson, setCreatedPerson] = useState(null)
  const [relationPublic, setRelationPublic] = useState(false)
  const [newPersonMatches, setNewPersonMatches] = useState([])
  const [sharedParentSiblingIds, setSharedParentSiblingIds] = useState([])
  const [sharedParentTarget, setSharedParentTarget] = useState(null)
  const [siblingParentSuggestions, setSiblingParentSuggestions] = useState([])
  const [coParentSuggestion,setCoParentSuggestion] = useState(null)
  const skippedCoParents=useRef(new Set())
  const linkFormRef = useRef(null)
  const [flowError, setFlowError] = useState('')
  const [flowNotice, setFlowNotice] = useState('')
  const [requests, setRequests] = useState([])
  const [requestBusy, setRequestBusy] = useState(null)
  const selectedNode = getSelectedFamilyNode(graphData, selectedId, memorialId)
  const sourceId = selectedNode?.memorial_id ?? memorialId
  const sourceName = selectedNode?.name || graphData?.nodes?.find(n => sid(n.memorial_id) === sid(memorialId))?.name || memorialTitle || ''
  const sourceCanEdit = selectedNode?.is_card ? selectedNode.can_add_card : sid(sourceId) === sid(memorialId) ? canEdit : selectedEditable.id === sid(sourceId) && selectedEditable.allowed
  const relationName = (type, node) => type === 'custom' ? text('Другая связь', 'Other relationship') : kinshipName(type, node, lang)
  const loadRequests = useCallback(async () => {
    try { const res = await familyAPI.getRequests(); setRequests(Array.isArray(res.data) ? res.data : []) }
    catch { setRequests([]) }
  }, [])
  useEffect(() => { loadRequests() }, [loadRequests, refreshKey])
  useEffect(() => {
    setSelectedId(null); setSelectedEditable({ id: null, allowed: false }); setShowAddForm(false); setCreatedPerson(null)
  }, [memorialId])
  useEffect(() => {
    let active = true
    setSelectedEditable({ id: null, allowed: false })
    if (!selectedNode?.restricted && Number(sourceId) > 0 && sid(sourceId) !== sid(memorialId)) memorialsAPI.get(sourceId).then(res => {
      if (active) setSelectedEditable({ id: sid(sourceId), allowed: ['owner', 'editor'].includes(res.data?.current_user_role) })
    }).catch(() => {})
    return () => { active = false }
  }, [sourceId, memorialId, selectedNode?.restricted])
  useEffect(() => {
    if (!showAddForm || flowMode !== 'existing') return
    let active = true
    const timer = setTimeout(async () => {
      setSearchLoading(true)
      try {
        const res = await familyAPI.searchMemorials(searchQuery.trim())
        if (active) { setAvailableMemorials((Array.isArray(res.data) ? res.data : []).filter(m => sid(m.id) !== sid(sourceId))); setFlowError('') }
      } catch { if (active) setFlowError(lang === 'en' ? 'Could not search memorials.' : 'Не удалось найти мемориалы.') }
      finally { if (active) setSearchLoading(false) }
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [searchQuery, showAddForm, flowMode, sourceId, lang])
  useEffect(() => {
    if (showAddForm) linkFormRef.current?.scrollIntoView?.({ block: 'start', behavior: 'auto' })
  }, [showAddForm])
  useEffect(() => {
    let active = true
    setNewPersonMatches([])
    if (!showAddForm || flowMode !== 'new' || createdPerson || newPerson.name.trim().length < 3) return
    const timer = setTimeout(() => familyAPI.searchMemorials(newPerson.name.trim()).then(res => {
      if (active) setNewPersonMatches(res.data.filter(m => sid(m.id) !== sid(sourceId)))
    }).catch(() => {}), 350)
    return () => { active = false; clearTimeout(timer) }
  }, [newPerson.name, showAddForm, flowMode, createdPerson, sourceId])
  const selectPerson = id => {
    setSelectedId(id); setCoParentSuggestion(null); setSharedParentTarget(null); setShowAddForm(false); setFlowError(''); setFlowNotice('')
  }
  const beginLink = () => {
    setShowAddForm(true); setCoParentSuggestion(null); setSharedParentTarget(null); setSearchQuery(''); setAvailableMemorials([]); setCreatedPerson(null)
    setFlowError(''); setFlowNotice(''); setRelationGender(''); setFlowMode(selectedNode?.can_add_card ? 'card' : 'existing'); setRelationPublic(false); setSharedParentSiblingIds([])
    setNewPerson({ name: '', birth_date: '', death_date: '', living: false, gender: '' }); setLivingConsent(false)
    setFormData({ related_memorial_id: '', relationship_type: '', custom_label: '', notes: '', nickname_for_visitor: '' })
  }
  const respondToRequest = async (id, decision) => {
    setRequestBusy(id); setFlowError('')
    try { if (decision === 'cancel') await familyAPI.cancelRequest(id); else await familyAPI.respondRequest(id, { decision }); await Promise.all([loadRequests(), loadData({ background: true })]) }
    catch (err) { setFlowError(err.response?.data?.detail || text('Не удалось обработать запрос.', 'Could not respond to the request.')) }
    finally { setRequestBusy(null) }
  }

  const [submitting, setSubmitting] = useState(false)

  const scopeInitializedForRef = useRef(null)
  const [treeFullscreen, setTreeFullscreen] = useState(false)
  const familyTreeRootRef = useRef(null)
  // ── Data loading ───────────────────────────────────────────────
  const revision = useRef(0)
  async function expandBranch(id) {
    const version = revision.current
    const { data } = await familyAPI.getFullTree(id, 1, true)
    if (version === revision.current) setGraphData(current =>
      current && String(current.root_id) === String(memorialId) ? mergeBranch(current, data) : current)
  }
  async function showPath(id) {
    const version = revision.current
    const { data } = await familyAPI.treePath(memorialId, id)
    if (version !== revision.current) return
    setGraphData(current => mergeBranch(current, data))
    selectPerson(id)
  }
  const loadData = useCallback(async (options = {}) => {
    const version = ++revision.current
    try {
      if (!options.background) setLoading(true)
      const [fullRes, relsRes, memRes] = await Promise.all([
        familyAPI.getFullTree(memorialId, 2, true),
        familyAPI.getRelationships(memorialId),
        memorialsAPI.get(memorialId).catch(() => null),
      ])
      if (version !== revision.current) return
      setMemorialTitle(memRes?.data?.name || '')
      const graph = fullRes.data
      setGraphData(graph)
      scopeInitializedForRef.current = memorialId
      setSavedLayout(memRes ? (memRes.data?.tree_layout_json ?? {}) : null)
      setRelationships(Array.isArray(relsRes.data) ? relsRes.data : [])
    } catch (err) {
      if (version !== revision.current) return
      console.error('Error loading family tree:', err)
      if (!options.background) { setGraphData(null); setRelationships([]) }
      setFlowError(lang === 'en' ? 'Could not load the family tree. Reload the page to try again.' : 'Не удалось загрузить семейное дерево. Обновите страницу, чтобы повторить.')
    } finally {
      if (version === revision.current) setLoading(false)
    }
  }, [memorialId, lang])

  useEffect(() => { loadData({ background: scopeInitializedForRef.current === memorialId }) }, [loadData, refreshKey, memorialId])

  // Relationship labels (BFS from root)
  const relLabels = useMemo(() => selectedKinshipLabels(graphData, sourceId, lang), [graphData, sourceId, lang])

  useEffect(() => {
    const onFs = () => {
      const el = familyTreeRootRef.current
      setTreeFullscreen(!!el && document.fullscreenElement === el)
    }
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  const toggleTreeFullscreen = useCallback(async () => {
    const el = familyTreeRootRef.current
    if (!el) return
    if (treeFullscreen) {
      if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen()
      else setTreeFullscreen(false)
      return
    }
    if (!el.requestFullscreen) { setTreeFullscreen(true); return }
    try { await el.requestFullscreen() }
    catch { setTreeFullscreen(true) }
  }, [treeFullscreen])

  useEffect(() => {
    if (!treeFullscreen) return undefined
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = event => {
      if (event.key === 'Escape' && !document.fullscreenElement) setTreeFullscreen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = previous; document.removeEventListener('keydown', onKey) }
  }, [treeFullscreen])

  const suggestFamilyLinks = (fromId, toId, type, gender, name, pending, isPublic) => {
    if (type === 'child') {
      const parent = graphData?.nodes?.find(n => sid(n.memorial_id) === sid(fromId))
      suggestFamilyLinks(toId, fromId, 'parent', parent?.gender, parent?.name, pending, isPublic)
      return
    }
    const fromRelations = getSelectedFamilyRelations(graphData, fromId)
    const toRelations = getSelectedFamilyRelations(graphData, toId)
    if (type === 'parent') {
      if (!pending) {
        const candidates = fromRelations.filter(r => r.type === 'parent' && sid(r.node.memorial_id) !== sid(toId) && !toRelations.some(other => ['spouse','partner','ex_spouse'].includes(other.type) && sid(other.node.memorial_id) === sid(r.node.memorial_id))).map(r => r.node)
        if (candidates.length) setCoParentSuggestion({ id: Number(toId), gender, name, candidates })
      }
      const siblings = fromRelations.filter(r => ['sibling','half_sibling'].includes(r.type) && !getSelectedFamilyRelations(graphData,r.node.memorial_id).some(p => p.type === 'parent' && sid(p.node.memorial_id) === sid(toId)))
      setSharedParentSiblingIds([])
      if (siblings.length) setSharedParentTarget({ id:Number(toId), gender, name, is_public:isPublic, siblings, pending })
    }
    if (type === 'sibling' && !pending) {
      const knownParents = fromRelations.filter(r => r.type === 'parent')
      const targetParents = toRelations.filter(r => r.type === 'parent')
      const source = graphData?.nodes?.find(n => sid(n.memorial_id) === sid(fromId))
      setSiblingParentSuggestions([
        ...knownParents.filter(r => !targetParents.some(p => sid(p.node.memorial_id) === sid(r.node.memorial_id))).map(r => ({ parent:r.node, childId:Number(toId), childName:name, is_public:isPublic })),
        ...targetParents.filter(r => !knownParents.some(p => sid(p.node.memorial_id) === sid(r.node.memorial_id))).map(r => ({ parent:r.node, childId:Number(fromId), childName:source?.name, is_public:isPublic })),
      ])
    }
  }

  // ── Form handlers ──────────────────────────────────────────────
  const handleAdd = async (e) => {
    e.preventDefault()
    if (!sourceCanEdit || !formData.relationship_type || submitting) return
    if (flowMode !== 'existing' && !createdPerson && newPerson.birth_date && !newPerson.living && newPerson.death_date && newPerson.death_date < newPerson.birth_date) {
      setFlowError(text('Дата смерти раньше даты рождения. Проверьте даты.', 'Check the dates. Death cannot precede birth.'))
      return
    }
    if (flowMode !== 'existing' && newPerson.living && !livingConsent) { setFlowError(text('Подтвердите согласие живого человека на создание страницы.', 'Confirm the living person’s consent to creating this page.')); return }
    setSubmitting(true); setFlowError(''); setFlowNotice('')
    try {
      if (flowMode === 'card') {
        const {data} = await familyAPI.addCard(sourceId, {
          name:newPerson.name.trim(), relationship_type:formData.relationship_type,
          gender:relationGender || null, custom_label:formData.custom_label || null,
          birth_date:newPerson.birth_date || null, death_date:newPerson.living ? null : newPerson.death_date || null,
          is_living:newPerson.living, consent:livingConsent,
        })
        setShowAddForm(false)
        await showPath(data.memorial_id)
        setFlowNotice(text('Карточка добавлена. Она видна только вам.', 'Private card added.'))
        return
      }
      let targetId = formData.related_memorial_id
      if (flowMode === 'new') {
        let person = createdPerson
        if (!person) {
          const birth_city=newPerson.unknown||newPerson.living?'':(newPerson.city||'').trim()
          if(!allowDuplicate && birth_city && newPerson.birth_date && newPerson.death_date){
            const {data}=await api.post('/kin/matches',{name:newPerson.name.trim(),birth_city,
              birth_date:newPerson.birth_date,death_date:newPerson.death_date})
            if(data.length){setDuplicates(data);return}
          }
          const res = await memorialsAPI.create({
            birth_city,
            name: newPerson.name.trim(), language: lang, is_public: false, gender: relationGender || null,
            birth_date: newPerson.birth_date ? `${newPerson.birth_date}T00:00:00` : null,
            death_date: !newPerson.living && newPerson.death_date ? `${newPerson.death_date}T00:00:00` : null,
          })
          person = res.data; setCreatedPerson(person)
        }
        targetId = person.id
      }
      if(flowMode==='existing'||createdPerson)await prepareRelativeGender(memorialsAPI,targetId,relationGender,lang)
      const res = await familyAPI.createRelationship(sourceId, { ...formData, related_memorial_id: Number(targetId), is_public: relationPublic })
      setFlowNotice(res.data?.status === 'pending'
        ? text('Запрос отправлен владельцу второй страницы. Связь появится после подтверждения.', 'Request sent to the other page owner. The relationship will appear after approval.')
        : text('Родственная связь сохранена в обе стороны.', 'Relationship saved in both directions.'))
      suggestFamilyLinks(sourceId, targetId, formData.relationship_type, relationGender,
        flowMode === 'new' ? newPerson.name : availableMemorials.find(m => sid(m.id) === sid(targetId))?.name,
        res.data?.status === 'pending', relationPublic)
      setShowAddForm(false); setCreatedPerson(null)
      await Promise.all([loadData({ background: true }), loadRequests()])
    } catch (err) {
      setFlowError(err.relationshipExplanation ? err.message : typeof err.response?.data?.detail === 'string' ? err.response.data.detail : t('family.add_error'))
    } finally { setSubmitting(false) }
  }

  const connectSiblingParent = async proposal => {
    setSubmitting(true); setFlowError('')
    try {
      const res = await familyAPI.createRelationship(proposal.childId, { related_memorial_id: proposal.parent.memorial_id, relationship_type: 'parent', is_public: proposal.is_public })
      setSiblingParentSuggestions(items => items.filter(item => item !== proposal))
      setFlowNotice(res.data?.status === 'pending' ? text('Запрос отправлен владельцу страницы.', 'Request sent to the page owner.') : text('Связь с родителем сохранена.', 'Parent relationship saved.'))
      await Promise.all([loadData({ background: true }), loadRequests()])
    } catch (err) { setFlowError(typeof err.response?.data?.detail === 'string' ? err.response.data.detail : t('family.add_error')) }
    finally { setSubmitting(false) }
  }

  useEffect(() => {
    if (coParentSuggestion || sharedParentTarget || siblingParentSuggestions.length) {
      familyTreeRootRef.current?.querySelector('.ft-request-inbox')?.scrollIntoView({ block: 'start', behavior: 'auto' })
    }
  }, [coParentSuggestion, sharedParentTarget, siblingParentSuggestions])

  const shareSavedParent = async () => {
    if (!sharedParentTarget || !sharedParentSiblingIds.length) return
    setSubmitting(true)
    let saved = 0, pending = 0
    const failedIds = []
    for (const id of sharedParentSiblingIds) {
      try {
        const res = await familyAPI.createRelationship(id, {
          related_memorial_id: sharedParentTarget.id, relationship_type: 'parent', is_public: sharedParentTarget.is_public,
        })
        if (res.data?.status === 'pending') pending += 1
        else saved += 1
      } catch { failedIds.push(id) }
    }
    setFlowNotice(text(`Для выбранных братьев/сестёр: сохранено ${saved}, ждёт подтверждения ${pending}, не удалось связать ${failedIds.length}. Исходная связь сохранена.`, `For selected siblings: saved ${saved}, awaiting approval ${pending}, could not link ${failedIds.length}. The original relationship is saved.`))
    setSharedParentSiblingIds(failedIds)
    if (!failedIds.length) setSharedParentTarget(null)
    await Promise.all([loadData({ background: true }), loadRequests()])
    setSubmitting(false)
  }

  useEffect(()=>{
    if(!sourceCanEdit || showAddForm || sharedParentTarget || coParentSuggestion || siblingParentSuggestions.length)return
    const parents=[...new Set((graphData?.edges||[]).flatMap(e=>e.type==='parent'&&sid(e.source)===sid(sourceId)?[sid(e.target)]:e.type==='child'&&sid(e.target)===sid(sourceId)?[sid(e.source)]:[]))]
    for(let i=0;i<parents.length;i++)for(let j=i+1;j<parents.length;j++){
      const a=parents[i],b=parents[j],key=[a,b].sort().join(':')
      if(skippedCoParents.current.has(key))continue
      if((graphData.edges||[]).some(e=>['spouse','partner','ex_spouse'].includes(e.type)&&[a,b].includes(sid(e.source))&&[a,b].includes(sid(e.target))))continue
      const person=graphData.nodes.find(n=>sid(n.memorial_id)===b),other=graphData.nodes.find(n=>sid(n.memorial_id)===a)
      if(person&&other){setCoParentSuggestion({id:person.memorial_id,name:person.name,gender:person.gender||person.voice_gender,candidates:[other]});return}
    }
  },[graphData,sourceId,sourceCanEdit,showAddForm,sharedParentTarget,coParentSuggestion,siblingParentSuggestions])
  const skipCoParents=()=>{
    for(const node of coParentSuggestion?.candidates||[])skippedCoParents.current.add([sid(coParentSuggestion.id),sid(node.memorial_id)].sort().join(':'))
    setCoParentSuggestion(null)
  }

  const connectCoParents = async otherId => {
    setSubmitting(true);setFlowError('')
    try {
      const res=await familyAPI.createRelationship(coParentSuggestion.id,{related_memorial_id:otherId,relationship_type:'spouse',is_public:false})
      setFlowNotice(res.data?.status==='pending'?text('Запрос о браке отправлен владельцу второй страницы.','Marriage request sent to the other owner.'):text('Связь супругов сохранена.','Spouse relationship saved.'))
      skipCoParents();await Promise.all([loadData({ background: true }),loadRequests()])
    }catch(err){setFlowError(typeof err.response?.data?.detail==='string'?err.response.data.detail:text('Не удалось сохранить связь супругов. Попробуйте ещё раз.','Could not save the spouse relationship. Please retry.'))}finally{setSubmitting(false)}
  }

  const handleDelete = async (relId) => {
    if (!confirm(t('family.delete_confirm'))) return
    try { await familyAPI.deleteRelationship(relId); await loadData({ background: true }) }
    catch (err) { alert(err.response?.data?.detail || t('family.error')) }
  }

  // Merge into the current JSON so older clients retain their coordinate snapshot.
  async function saveOakRows(oakRows) {
    const version = revision.current
    const {data} = await memorialsAPI.get(memorialId)
    const layout = data.tree_layout_json ?? {}
    if (version !== revision.current ||
        JSON.stringify(layout.oakRows ?? []) !== JSON.stringify(savedLayout?.oakRows ?? [])) {
      throw new Error('layout-changed')
    }
    const next = {...layout, oakRows}
    await memorialsAPI.update(memorialId, {tree_layout_json: next})
    if (revision.current === version) setSavedLayout(next)
  }

  // ── Render ─────────────────────────────────────────────────────
  if (loading) return <div className="loading">{t('family.loading')}</div>

  const oak = !!graphData?.nodes?.length

  return (
    <div
      ref={familyTreeRootRef}
      className={`family-tree${treeFullscreen ? ' family-tree--fullscreen' : ''}`}
    >
      {/* Header */}
      <div className="tree-header">
        <h2>{t('family.title')}</h2>
      </div>
      {!treeFullscreen && <div className="kin-shortcut">
        <button type="button" className="btn btn-secondary" onClick={()=>navigate('/kin?source='+memorialId)}>{text('Найти мемориал','Find a memorial')}</button>
        <button type="button" className="btn btn-secondary" onClick={()=>navigate('/kin?source='+memorialId+'&tab=requests')}>{text('Заявки','Requests')}</button>
      </div>}
      {flowError && <div className="ft-flow-error" role="alert">{flowError}{createdPerson && <span> {text('Страница уже создана. Повторите сохранение связи или откройте её:', 'The page has been created. Retry saving the relationship or open it:')} <button type="button" onClick={() => navigate(`/memorials/${createdPerson.id}`)}>{createdPerson.name}</button></span>}</div>}
      {flowNotice && <p className="ft-flow-notice" role="status">{flowNotice}</p>}
      {siblingParentSuggestions.length > 0 && <section className="ft-request-inbox" role="status"><h3>{text('Связать с теми же родителями?', 'Connect to the same parents?')}</h3>{siblingParentSuggestions.map(proposal => <div key={`${proposal.childId}:${proposal.parent.memorial_id}`}><p>{proposal.parent.name} — {text('также', 'also')} {kinshipName('parent', proposal.parent, lang).toLowerCase()} {proposal.childName}?</p><button type="button" className="btn btn-primary" disabled={submitting} onClick={() => connectSiblingParent(proposal)}>{text('Да, связать', 'Yes, connect')}</button></div>)}<button type="button" className="btn" disabled={submitting} onClick={() => setSiblingParentSuggestions([])}>{text('Пропустить', 'Skip')}</button></section>}
      {coParentSuggestion && !sharedParentTarget && !siblingParentSuggestions.length && <section className="ft-request-inbox"><h3>{text('Уточните связь между родителями','Confirm the parents’ relationship')}</h3><p>{text('Общие дети не означают, что родители состояли в браке. Подтвердите только известную вам связь или пропустите.','Shared children do not imply marriage. Confirm only what you know or skip.')}</p>{coParentSuggestion.candidates.map(node=><div key={node.memorial_id}><p>{coParentSuggestion.name} — {kinshipName('spouse',coParentSuggestion,lang).toLowerCase()} {memorialName(node)}?</p><button type="button" className="btn btn-primary" disabled={submitting} onClick={()=>connectCoParents(node.memorial_id)}>{text('Да, связать как супругов','Yes, connect as spouses')}</button></div>)}<button type="button" className="btn" disabled={submitting} onClick={skipCoParents}>{text('Пропустить','Skip')}</button></section>}
      {sharedParentTarget && <section className="ft-request-inbox"><h3>{sharedParentTarget.pending ? text('Запрос отправлен. Уточните связь с братьями и сёстрами.', 'Request sent. Confirm relationships with siblings.') : `${text('Связь сохранена:', 'Relationship saved:')} ${kinshipName('parent', sharedParentTarget, lang).toLowerCase()}. ${text('Уточните связь с братьями и сёстрами.', 'Confirm relationships with siblings.')}`}</h3><p className="form-hint">{text('Отметьте только известные вам связи. Выбор не означает, что у этих людей оба родителя общие.', 'Select only relationships you know. This does not imply both parents are shared.')}</p>{sharedParentTarget.siblings.map(({ node }) => <label className="ft-checkbox" key={node.memorial_id}><input type="checkbox" disabled={submitting} checked={sharedParentSiblingIds.includes(node.memorial_id)} onChange={e => setSharedParentSiblingIds(ids => e.target.checked ? [...ids, node.memorial_id] : ids.filter(id => id !== node.memorial_id))} />{sharedParentTarget.name} — {`${text('также', 'also a')} ${kinshipName('parent',sharedParentTarget,lang).toLowerCase()}`} {node.name}?</label>)}<div className="ft-flow-modes"><button type="button" disabled={submitting || !sharedParentSiblingIds.length} onClick={shareSavedParent}>{submitting ? t('common.saving') : text('Связать выбранных', 'Link selected people')}</button><button type="button" disabled={submitting} onClick={() => setSharedParentTarget(null)}>{text('Пропустить', 'Skip')}</button></div></section>}
      {!oak && sourceCanEdit && !showAddForm && !treeFullscreen && (
        <div className="story-saved ft-start">
          <span>{text('К кому добавляем родственника?', 'Who are you adding a relative to?')} <strong>{sourceName}</strong></span>
          <button type="button" className="btn btn-primary" onClick={beginLink}>{text('Добавить родственника', 'Add a relative')}</button>
        </div>
      )}
      {sourceCanEdit && showAddForm && (
        <form ref={linkFormRef} onSubmit={handleAdd} className="relationship-form ft-link-form">
          <h3>{text('Добавляем родственника', 'Add a relative')} · {sourceName}</h3>
          <div className="form-group"><label htmlFor="ft-relation">{text('1. Кого добавляем?', '1. Who are you adding?')}</label><RelationshipTypeSelect id="ft-relation" disabled={submitting} type={formData.relationship_type} gender={relationGender} onChange={o=>{setFormData(f=>({...f,relationship_type:o.type}));setRelationGender(o.gender||'')}}/></div>
          <h4>{text('2. Как добавить?', '2. How to add?')}</h4>
          <div className="ft-flow-modes">
            {sourceId>0&&<button type="button" onClick={()=>navigate('/kin?source='+sourceId)}>{text('Найти мемориал · имя или код','Find a memorial · name or code')}</button>}
            {selectedNode?.can_add_card && <button type="button" disabled={submitting || !!createdPerson} aria-pressed={flowMode === 'card'} onClick={()=>{setFlowMode('card');setFlowError('')}}>{text('Карточка · бесплатно','Free card')}</button>}
            {!selectedNode?.is_card && <><button type="button" disabled={submitting || !!createdPerson} aria-pressed={flowMode === 'existing'} onClick={() => { setFlowMode('existing'); setFlowError('') }}>{text('Мои мемориалы', 'My memorials')}</button>
            <button type="button" disabled={submitting || !!createdPerson} aria-pressed={flowMode === 'new'} onClick={() => { setNewPerson(person => ({ ...person, name: person.name || searchQuery.trim() })); setFlowMode('new'); setFlowError('') }}>{text('Новый мемориал', 'New memorial')}</button></>}
          </div>
          {flowMode === 'existing' ? <div className="form-group">
            <label htmlFor="ft-memorial-search">{text('Имя или фамилия', 'Name or surname')}</label>
            <input id="ft-memorial-search" value={searchQuery} onChange={e => { setSearchQuery(e.target.value); setAvailableMemorials([]); setSearchLoading(true); setFlowError(''); setFormData(f => ({ ...f, related_memorial_id: '' })) }} disabled={submitting} />
            {searchLoading && <span role="status">{text('Поиск…', 'Searching…')}</span>}
            <div className="ft-search-results">{availableMemorials.map(m => <div key={m.id} className="ft-search-result"><button type="button" disabled={submitting} aria-pressed={sid(formData.related_memorial_id) === sid(m.id)} onClick={() => setFormData(f => ({ ...f, related_memorial_id: m.id }))}>{m.cover_photo_id ? <ApiMediaImage mediaId={m.cover_photo_id} alt="" thumbnail="small" className="ft-search-portrait" /> : <span className="ft-search-initials" aria-hidden="true">{getInitials(m.name)}</span>}<span className="ft-search-person"><strong>{m.name}</strong><small>{m.birth_date ? new Date(m.birth_date).getFullYear() : ''}{m.death_date ? ` — ${new Date(m.death_date).getFullYear()}` : ''}</small></span></button><a href={`${import.meta.env.BASE_URL}${m.is_public === false ? 'memorials' : 'm'}/${m.id}`} target="_blank" rel="noopener noreferrer">{text('Открыть страницу', 'Open page')} ↗</a></div>)}</div>
            {!searchLoading && searchQuery && !availableMemorials.length && <span>{text('Не найдено. Можно создать новую страницу родственника.', 'No results. You can create a new relative page.')}</span>}
          </div> : <>
            <div className="form-group"><label htmlFor="ft-person-name">{text('Полное имя', 'Full name')}</label><input id="ft-person-name" required maxLength={255} value={createdPerson?.name || newPerson.name} disabled={submitting || !!createdPerson} onChange={e => setNewPerson(p => ({ ...p, name: e.target.value }))} /></div>
            {newPersonMatches.length > 0 && <div className="ft-search-results"><p>{text('Похожие страницы уже существуют. Проверьте их перед созданием:', 'Similar pages already exist. Check them before creating a page:')}</p>{newPersonMatches.map(m => <button type="button" key={m.id} disabled={submitting} onClick={() => { setFlowMode('existing'); setSearchQuery(m.name); setAvailableMemorials([m]); setFormData(f => ({ ...f, related_memorial_id: m.id })) }}>{memorialName(m)} {m.birth_date ? new Date(m.birth_date).getFullYear() : ''} — {text('выбрать существующий', 'use existing page')}</button>)}</div>}
            {flowMode==='new'&&!newPerson.living&&<>
              <label>{text('Город рождения','Birth town')}<input maxLength={100} required={!newPerson.unknown}
                disabled={submitting||!!createdPerson||!!newPerson.unknown} pattern=".*\S.*" value={newPerson.unknown?'':newPerson.city||''}
                onChange={e=>setNewPerson({...newPerson,city:e.target.value})}/></label>
              <label className="ft-checkbox"><input type="checkbox" disabled={submitting||!!createdPerson} checked={!!newPerson.unknown}
                onChange={e=>setNewPerson({...newPerson,unknown:e.target.checked})}/>{text('Не знаю город рождения','Unknown birth town')}</label>
              {duplicates.length>0&&<div role="alert">
                <p>{text('Совпали ФИО, обе даты и город рождения. Проверьте мемориал.','The name, dates and town match. Check the existing memorial.')}</p>
                {duplicates.map(m=><p key={m.id}><button type="button" onClick={()=>navigate('/kin?source='+sourceId+'&q='+encodeURIComponent(m.name)+'&target='+m.id)}>{m.name} · {text('Открыть совпадение','Review match')}</button></p>)}
                <label className="ft-checkbox"><input type="checkbox" checked={allowDuplicate} onChange={e=>setAllowDuplicate(e.target.checked)}/>{text('Это другой человек','This is someone else')}</label>
              </div>}
            </>}
            <div className="ft-date-fields"><div className="form-group"><label htmlFor="ft-birth">{text('Дата рождения (необязательно)', 'Birth date (optional)')}</label><input id="ft-birth" type="date" disabled={submitting || !!createdPerson} value={newPerson.birth_date} onChange={e => setNewPerson(p => ({ ...p, birth_date: e.target.value }))} /></div><div className="form-group"><label htmlFor="ft-death">{text('Дата смерти (необязательно)', 'Death date (optional)')}</label><input id="ft-death" type="date" disabled={submitting || !!createdPerson || newPerson.living} min={newPerson.birth_date || undefined} value={newPerson.living ? '' : newPerson.death_date} onChange={e => setNewPerson(p => ({ ...p, death_date: e.target.value }))} /></div></div>
            <label className="ft-checkbox"><input type="checkbox" checked={newPerson.living} disabled={submitting || !!createdPerson} onChange={e => setNewPerson(p => ({ ...p, living: e.target.checked }))} />{text('Человек жив', 'This person is living')}</label>
            {newPerson.living && <label className="ft-checkbox"><input type="checkbox" required checked={livingConsent} disabled={submitting || !!createdPerson} onChange={e => setLivingConsent(e.target.checked)} />{text('У меня есть согласие этого человека на создание его страницы.', 'I have this person’s consent to create their page.')}</label>}
            <p className="form-hint">{flowMode === 'card' ? text('Видна только вам. Не занимает место по тарифу. Позже можно создать мемориал.', 'Private. No plan slot required. You can create a memorial later.') : text('Новая страница будет приватной. Фото и воспоминания можно добавить позже.', 'The new page will be private. You can add photos and memories later.')}</p>
          </>}

          {formData.relationship_type === 'custom' && <div className="form-group"><label htmlFor="ft-custom">{t('family.form_custom_label')}</label><input id="ft-custom" required maxLength={100} value={formData.custom_label} onChange={e => setFormData(f => ({ ...f, custom_label: e.target.value }))} /></div>}
          {['sibling', 'half_sibling'].includes(formData.relationship_type) && <p className="form-hint">{text('Эта связь не добавляет общих родителей. Свяжите каждого с известными родителями отдельно.', 'This relationship does not add shared parents. Link each person to their known parents separately.')}</p>}
          <h4>{text('3. Проверьте связь', '3. Check the relationship')}</h4>
          {formData.relationship_type && <p role="status" className="ft-link-sentence">{flowMode !== 'existing' ? (createdPerson?.name || newPerson.name || text('Новый родственник', 'New relative')) : (availableMemorials.find(m => sid(m.id) === sid(formData.related_memorial_id))?.name || text('Выбранный человек', 'Selected person'))} — {formData.relationship_type === 'custom' ? formData.custom_label : choiceLabel(formData.relationship_type,relationGender,lang)} {text('для', 'of')} {sourceName}.</p>}
          {flowMode !== 'card' && <><label className="ft-checkbox"><input type="checkbox" checked={relationPublic} disabled={submitting} onChange={e => setRelationPublic(e.target.checked)} />{text('Показывать эту связь публично', 'Show this relationship publicly')}</label>
          <p className="form-hint">{text('Если второй мемориал принадлежит другому владельцу, он получит запрос подтверждения.', 'If the other memorial belongs to another owner, they will receive an approval request.')}</p>
          </>}
          <div className="ft-flow-modes"><button type="submit" className="btn btn-primary" disabled={submitting || (duplicates.length>0&&!allowDuplicate) || !formData.relationship_type || (flowMode === 'existing' ? !formData.related_memorial_id : !newPerson.name.trim() && !createdPerson)}>{submitting ? t('common.saving') : flowMode === 'card' ? text('Добавить карточку','Add card') : text('Подтвердить связь', 'Confirm relationship')}</button><button type="button" disabled={submitting} onClick={() => setShowAddForm(false)}>{t('common.cancel')}</button></div>
        </form>
      )}
      {requests.filter(r => r.status === 'pending').length > 0 && <section className="ft-request-inbox"><h3>{text('Запросы родственных связей', 'Relationship requests')}</h3>{requests.filter(r => r.status === 'pending').map(r => <div key={r.id} className="ft-request-item"><span>{r.message&&<blockquote>{r.message}</blockquote>}{r.related_memorial_name} — {relationName(r.relationship_type)} {text('для', 'of')} {r.memorial_name}. <small>{r.can_respond ? text('Ожидает вашего решения', 'Awaiting your decision') : text('Ожидает подтверждения владельца', 'Awaiting owner approval')}</small></span><small>{r.is_public ? text('Связь будет публичной, если обе страницы публичны.', 'The link will be public if both pages are public.') : text('Связь доступна участникам с доступом к страницам.', 'The link is visible to page participants.')}</small>{r.can_respond ? <div><button type="button" disabled={requestBusy === r.id} onClick={() => respondToRequest(r.id, 'accept')}>{text('Принять', 'Accept')}</button><button type="button" disabled={requestBusy === r.id} onClick={() => respondToRequest(r.id, 'reject')}>{text('Отклонить', 'Reject')}</button></div> : <button type="button" disabled={requestBusy === r.id} onClick={() => respondToRequest(r.id, 'cancel')}>{text('Отменить запрос', 'Cancel request')}</button>}</div>)}</section>}

      {/* Empty state */}
      {!oak && !flowError && (
        <div className="ft-empty">
          <div className="ft-empty-title">{t('family.empty_title')}</div>
          <div className="ft-empty-hint">{t('family.empty_hint')}</div>
        </div>
      )}

      {oak && <FamilyOak onPath={showPath} onRefresh={async id => {
        if (id) await showPath(id)
        else { selectPerson(memorialId); await loadData({background:true}) }
      }} onConvert={id=>navigate(`/memorials/${id}?tab=family`)} onExpand={expandBranch} key={memorialId} graph={graphData} selected={sourceId} labels={relLabels}
        onSelect={selectPerson} onOpen={selectedNode?.restricted ? null : () => navigate(`/memorials/${sourceId}?tab=media`)}
        onAdd={sourceCanEdit && !showAddForm ? beginLink : null}
        fullscreen={treeFullscreen} onFullscreen={toggleTreeFullscreen}
        startExpanded={graphData.nodes.length <= 32} oakRows={savedLayout?.oakRows}
        onSaveRows={canEdit && savedLayout !== null ? saveOakRows : null} />}

      {/* Relations list */}
      {relationships.length > 0 && (
        <div className="relations-list">
          <h3>{t('family.relations_title')}</h3>
          {relationships.map(rel => (
            <div key={rel.id} className="relation-item">
              <span>
                {rel.related_memorial_name} —{' '}
                {rel.relationship_type === 'custom' && rel.custom_label
                  ? rel.custom_label
                  : relationName(rel.relationship_type, graphData?.nodes?.find(n=>String(n.memorial_id)===String(rel.related_memorial_id)))}
              </span>
              {canEdit && (
                <button className="btn btn-sm btn-danger" onClick={() => handleDelete(rel.id)}>
                  {t('family.delete')}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
