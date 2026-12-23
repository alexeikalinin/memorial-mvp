import { treeViewportStyle } from '../utils/familyTreeViewport.js'
import {memorialName} from '../utils/memorialName'
import RelationshipTypeSelect from './RelationshipTypeSelect'
import {choiceLabel,prepareRelativeGender} from '../utils/relationshipChoices'
import { selectedKinshipLabels, kinshipName } from '../utils/familyTreeKinship.js'
import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLanguage } from '../contexts/LanguageContext'
import { familyAPI, memorialsAPI } from '../api/client'
import ApiMediaImage from './ApiMediaImage'
import calcTree from 'relatives-tree'
import {
  buildGenerationLayout,
  buildSurnameClusterStyles,
  isCrossFamilySpouseEdge,
} from '../utils/familyTreeGenerationLayout.js'
import {
  buildOrthogonalConnectors,
  getSpouseMarriageMarkers,
} from '../utils/familyTreeOrthogonalConnectors.js'
import { filterGraphToScope, getFamilyOfNode, FAMILY_CONFIG } from '../utils/familyTreeScope.js'
import { getSelectedFamilyNode, getSelectedFamilyRelations } from '../utils/familyTreeSelection.js'
import { resolveTreePositions } from '../utils/familyTreePositions.js'
import './FamilyTree.css'
import { mergeBranch } from '../utils/familyOak'
import FamilyOak from './FamilyOak'

// ── Grid constants ─────────────────────────────────────────────────
// CELL_W / CELL_H are passed to calcTree as the grid unit size.
// Each node is positioned at: left * HW, top * HH
const CELL_W = 180   // grid cell width  (px)
const CELL_H = 230   // grid cell height (px)
const HW = CELL_W / 2
const HH = CELL_H / 2

// Visual card size (must be ≤ CELL dimensions to avoid overlap)
const NODE_W = 110
const NODE_H = 160

// Centering offset: card is placed at center of cell
const OFF_X = (HW - NODE_W / 2)
const OFF_Y = (HH - NODE_H / 2)

const MIN_SCALE = 0.05
const MAX_SCALE = 3
const VIEW_PAD = 24
/** Показывать иконку брака между супругами при достаточном приближении */


/** Bound wheel/pinch scale and avoid accumulating floating-point noise. */
function snapTreeScale(s) {
  const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, s))
  return Math.round(clamped * 1000) / 1000
}

function fitInnerInViewport(canvasEl, innerW, innerH) {
  const cw = canvasEl.offsetWidth
  const ch = canvasEl.offsetHeight
  if (!cw || !ch || !innerW || !innerH) return null
  const sx = (cw - 2 * VIEW_PAD) / innerW
  const sy = (ch - 2 * VIEW_PAD) / innerH
  const scale = snapTreeScale(Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min(sx, sy))))
  const cx = innerW / 2
  const cy = innerH / 2
  return { x: cw / 2 - cx * scale, y: ch / 2 - cy * scale, scale }
}

/**
 * Fit the viewport to the actual bounding box of rendered nodes.
 * More accurate than fitInnerInViewport when the canvas has top/side padding.
 */
function fitNodesBoundingBox(canvasEl, positions, nodeSize, pad) {
  const _pad = pad ?? VIEW_PAD
  const cw = canvasEl.offsetWidth
  const ch = canvasEl.offsetHeight
  if (!cw || !ch || !positions || !Object.keys(positions).length) return null
  const nw = nodeSize?.w ?? 90
  const nh = nodeSize?.h ?? 148
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const pos of Object.values(positions)) {
    const x = pos.x != null ? pos.x : (pos.cx - nw / 2)
    const y = pos.y != null ? pos.y : (pos.cy - nh / 2)
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x + nw > maxX) maxX = x + nw
    if (y + nh > maxY) maxY = y + nh
  }
  if (minX === Infinity) return null
  const contentW = maxX - minX
  const contentH = maxY - minY
  const sx = (cw - 2 * _pad) / contentW
  const usableHeight = Math.max(160, ch - 80)
  const sy = (usableHeight - 2 * _pad) / contentH
  const scale = snapTreeScale(Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min(sx, sy))))
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  return { x: cw / 2 - cx * scale, y: usableHeight / 2 - cy * scale, scale }
}

function centerRootInViewport(canvasEl, rootNode) {
  const cw = canvasEl.offsetWidth
  const ch = canvasEl.offsetHeight
  if (!rootNode || !cw) return null
  const rootX = rootNode.left * HW + OFF_X + NODE_W / 2
  const rootY = rootNode.top * HH + OFF_Y + NODE_H / 2
  return { x: cw / 2 - rootX, y: ch / 2 - rootY, scale: 1 }
}

// ── Helpers ────────────────────────────────────────────────────────
const sid = (id) => String(id)

function getInitials(name) {
  if (!name) return '?'
  return name.split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase()
}





/** Цвет рамки кластера по фамилии (любой мемориал с этой последней/единственной фамилией в графе). */


/**
 * Двухцветная рамка 50/50 (девичья фамилия | фамилия в браке), без border-image — стабильно в Chrome/Safari.
 * Сторона цвета привязана к положению веток (см. oldOnRight ниже по графу).
 */






/**
 * В дереве есть «своя» линия девичьей фамилии: ребро не супружеское к мемориалу,
 * у которого последняя фамилия = maidenSurname (родитель, ребёнок, брат/сестра и т.д.).
 * Только тогда — рамка 50/50 девичья|мужа. Иначе одна рамка по последней фамилии (семья мужа).
 */


// Convert backend graph (nodes + edges) → relatives-tree format
function toLibNodes(graphNodes, graphEdges) {
  const idSet = new Set(graphNodes.map(n => sid(n.memorial_id)))
  const parentsOf  = {}
  const childrenOf = {}
  const siblingsOf = {}
  const spousesOf  = {}

  for (const id of idSet) {
    parentsOf[id]  = new Set()
    childrenOf[id] = new Set()
    siblingsOf[id] = new Set()
    spousesOf[id]  = new Set()
  }

  for (const e of graphEdges) {
    const src = sid(e.source), tgt = sid(e.target)
    if (!idSet.has(src) || !idSet.has(tgt)) continue
    // API: PARENT / adoptive_parent / step_parent — memorial_id=ребёнок, related=родитель (ребро child→parent).
    // API: CHILD / adoptive_child / step_child — memorial_id=родитель, related=ребёнок (ребро parent→child).
    if (e.type === 'parent' || e.type === 'adoptive_parent' || e.type === 'step_parent') {
      parentsOf[src].add(tgt)
      childrenOf[tgt].add(src)
    } else if (e.type === 'child' || e.type === 'adoptive_child' || e.type === 'step_child') {
      parentsOf[tgt].add(src)
      childrenOf[src].add(tgt)
    // sibling-like types → siblings slot
    } else if (e.type === 'sibling' || e.type === 'half_sibling') {
      siblingsOf[src].add(tgt)
      siblingsOf[tgt].add(src)
    // spouse-like types → spouses slot
    } else if (e.type === 'spouse' || e.type === 'partner' || e.type === 'ex_spouse') {
      spousesOf[src].add(tgt)
      spousesOf[tgt].add(src)
    }
    // custom → не отображается в дереве, только в списке связей
  }

  return graphNodes.map(n => {
    const id = sid(n.memorial_id)
    return {
      id,
      gender: n.gender === 'female' ? 'female' : 'male',
      parents:  [...parentsOf[id]].map(i => ({ id: i, type: 'blood' })),
      children: [...childrenOf[id]].map(i => ({ id: i, type: 'blood' })),
      siblings: [...siblingsOf[id]].map(i => ({ id: i, type: 'blood' })),
      spouses:  [...spousesOf[id]].map(i => ({ id: i, type: 'married' })),
    }
  })
}

// ── Node Card ──────────────────────────────────────────────────────
function NodeCard({ extNode, nodeMap, isRoot, relLabel, clusterStyle, onClick, isSelected }) {
  const { t } = useLanguage()
  const memorial = nodeMap[extNode.id]

  const x = extNode.left * HW + OFF_X
  const y = extNode.top  * HH + OFF_Y

  if (extNode.placeholder || !memorial) {
    // Placeholder: unknown family member
    return (
      <div
        className="ft-node ft-node--placeholder"
        style={{ position: 'absolute', left: x, top: y, width: NODE_W, height: NODE_H }}
      >
        <div className="ft-node-avatar-wrap">
          <div className="ft-node-avatar">
            <span className="ft-node-initials">?</span>
          </div>
        </div>
        <div className="ft-node-info">
          <div className="ft-node-name ft-node-name--unknown">{t('family.unknown')}</div>
        </div>
      </div>
    )
  }

  const isDeceased = !!memorial.death_year

  const clusterBorder = clusterStyle
    ? { borderLeft: `4px solid ${clusterStyle.borderColor}` }
    : {}

  return (
    <div
      className={[
        'ft-node',
        isSelected ? 'ft-node--selected' : '',
        clusterStyle ? 'ft-node--pedigree-accent' : '',
        isRoot ? 'ft-node--root' : '',
        isDeceased ? 'ft-node--deceased' : 'ft-node--living',
      ].filter(Boolean).join(' ')}
      style={{ position: 'absolute', left: x, top: y, width: NODE_W, height: NODE_H, ...clusterBorder }}
      onClick={() => onClick(memorial.memorial_id)}
      role="button" tabIndex={0} aria-pressed={!!isSelected}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(memorial.memorial_id) } }}
      title={[memorial.name, memorial.maiden_name, relLabel].filter(Boolean).join(' — ')}
    >
      <div className="ft-node-avatar-wrap">
        {isDeceased && (
          <span className="ft-node-candle-badge" title={t('family.deceased')} aria-hidden="true">
            🕯
          </span>
        )}
        <div className="ft-node-avatar">
          {(memorial.avatar_photo_id || memorial.cover_photo_id) ? (
            <ApiMediaImage
              mediaId={(memorial.avatar_photo_id || memorial.cover_photo_id)}
              thumbnail={null}
              portrait={{ memorialId: memorial.memorial_id, kind: 'avatar', version: JSON.stringify(memorial.portrait_settings || {}) }}
              alt={memorial.name}
              className="ft-node-img ft-node-img--hidpi"
              onError={e => { e.target.style.display = 'none' }}
            />
          ) : (
            <span className="ft-node-initials">{getInitials(memorial.name)}</span>
          )}
        </div>
        {isRoot && <div className="ft-node-root-ring" />}
      </div>
      <div className="ft-node-info">
        <div className="ft-node-name">{memorialName(memorial)}</div>
        {(memorial.birth_year || memorial.death_year) && (
          <div className="ft-node-years">
            {memorial.birth_year || '?'}{memorial.death_year ? ` — ${memorial.death_year}` : ''}
          </div>
        )}
        {relLabel && (
          <div className="ft-node-rel-label">{relLabel}</div>
        )}
      </div>
    </div>
  )
}

/** GOT-style circle node: round avatar + name + years below, no heavy card box */
function GenTreeNodeCard({
  memorial,
  left,
  top,
  nodeW,
  nodeH,
  isRoot,
  isBridge,
  clusterStyle,
  relLabel,
  onClick,
  isSelected,
  editMode,
  onNodeDragStart,
  onPortDragStart,
}) {
  const isDeceased = !!memorial.death_year
  const ringColor = clusterStyle?.borderColor || (isDeceased ? 'rgba(180,150,100,0.7)' : 'rgba(100,180,255,0.7)')
  const ringWidth = isRoot ? 3 : 2
  const avatarSize = nodeW - 10  // circle fits within node width with small margin
  const avatarOffset = (nodeW - avatarSize) / 2

  const boxShadow = isBridge
    ? `0 0 0 ${ringWidth}px ${ringColor}, 0 0 0 4px rgba(220,175,95,0.5), 0 0 18px rgba(220,175,95,0.3)`
    : isRoot
      ? `0 0 0 ${ringWidth}px ${ringColor}, 0 0 0 5px rgba(255,255,255,0.15), 0 0 20px ${ringColor}`
      : `0 0 0 ${ringWidth}px ${ringColor}`

  return (
    <div
      className={[
        'ft-node ft-node--circle',
        isSelected ? 'ft-node--selected' : '',
        isRoot ? 'ft-node--root' : '',
        isBridge ? 'ft-node--bridge' : '',
        isDeceased ? 'ft-node--deceased' : 'ft-node--living',
        editMode ? 'ft-node--edit' : '',
      ].filter(Boolean).join(' ')}
      data-memorial-id={memorial.memorial_id}
      style={{ position: 'absolute', left, top, width: nodeW, height: nodeH, cursor: editMode ? 'grab' : undefined }}
      onClick={editMode ? undefined : () => onClick(memorial.memorial_id)}
      onMouseDown={editMode ? (e) => { e.stopPropagation(); onNodeDragStart(memorial.memorial_id, e) } : undefined}
      role="button"
      tabIndex={0}
      aria-pressed={!!isSelected}
      onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !editMode) { e.preventDefault(); onClick(memorial.memorial_id) } }}
      title={[memorial.name, memorial.maiden_name, relLabel].filter(Boolean).join(' — ')}
    >
      {/* Port handles for drawing connections in edit mode */}
      {editMode && (
        <div className="ft-node-ports" style={{left:avatarOffset,top:4,width:avatarSize,height:avatarSize}} onClick={e => e.stopPropagation()}>
          {['top', 'right', 'bottom', 'left'].map(side => (
            <div
              key={side}
              className={`ft-node-port ft-node-port--${side}`}
              onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); onPortDragStart(memorial.memorial_id) }}
            />
          ))}
        </div>
      )}
      {/* Circle avatar — deceased: dimmed; living: full brightness */}
      {/* top: 4 so the box-shadow ring (2px) doesn't get clipped by parent overflow:hidden */}
      <div
        className={`ft-circle-avatar${isDeceased ? ' ft-circle-avatar--deceased' : ''}`}
        style={{
          width: avatarSize,
          height: avatarSize,
          left: avatarOffset,
          top: 4,
          boxShadow,
        }}
      >
        {(memorial.avatar_photo_id || memorial.cover_photo_id) ? (
          <ApiMediaImage
            mediaId={(memorial.avatar_photo_id || memorial.cover_photo_id)}
            thumbnail={null}
              portrait={{ memorialId: memorial.memorial_id, kind: 'avatar', version: JSON.stringify(memorial.portrait_settings || {}) }}
            alt={memorial.name}
            className="ft-circle-img"
          />
        ) : (
          <span className="ft-circle-initials">{getInitials(memorial.name)}</span>
        )}
        {isRoot && <div className="ft-circle-root-pulse" />}
      </div>

      {/* Candle — outside avatar so it's not clipped by overflow:hidden */}
      {isDeceased && (
        <span
          className="ft-circle-candle"
          style={{ left: avatarOffset + avatarSize - 20, top: avatarSize - 16 }}
          aria-hidden="true"
        >🕯</span>
      )}

      {/* Text below circle */}
      <div className="ft-circle-info" style={{ top: avatarSize + 18 }}>
        <div className="ft-circle-name">{memorial.name}</div>
        {(memorial.birth_year || memorial.death_year) && (
          <div className="ft-circle-years">
            {memorial.birth_year || '?'}{memorial.death_year ? `–${memorial.death_year}` : ''}
          </div>
        )}
        {relLabel && (
          <div className="ft-circle-rel">{relLabel}</div>
        )}
      </div>
    </div>
  )
}

// ── Connected-families mini card ───────────────────────────────────


// ── Stub Node Card (locked family member) — GOT-style circle ──────
function StubNodeCard({ memorial, left, top, nodeW, nodeH, onUnlock }) {
  const { t, lang } = useLanguage()
  const isBranch = memorial._family?.startsWith('node:')
  const branchLabel = lang === 'en' ? 'Show relatives' : 'Показать родных'
  const familyColor = FAMILY_CONFIG[memorial._family]?.color || 'rgba(200,169,126,0.6)'
  const avatarSize = nodeW - 10
  const avatarOffset = (nodeW - avatarSize) / 2
  return (
    <div
      className="ft-node ft-node--circle ft-node--stub"
      style={{
        position: 'absolute',
        left,
        top,
        width: nodeW,
        height: nodeH,
        '--stub-color': familyColor,
      }}
      title={isBranch ? `${memorial.name} — ${branchLabel}` : `${memorial.name} — ${memorial._family} Family`}
      onClick={onUnlock}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onUnlock()}
    >
      <div
        className="ft-circle-avatar ft-circle-avatar--stub"
        style={{
          width: avatarSize,
          height: avatarSize,
          left: avatarOffset,
          top: 4,
          boxShadow: `0 0 0 2px ${familyColor}`,
        }}
      >
        <span className="ft-stub-lock" aria-hidden="true">{isBranch ? '+' : '🔒'}</span>
      </div>
      <div className="ft-circle-info" style={{ top: avatarSize + 18 }}>
        <div className="ft-circle-name ft-circle-name--stub">
          {memorial.name.split(' ')[0]}
        </div>
        <div className="ft-stub-family-tag">{isBranch ? (lang === 'en' ? 'Family branch' : 'Родственная ветвь') : memorial._family}</div>
        <button
          className="ft-stub-unlock-btn"
          onClick={(e) => { e.stopPropagation(); onUnlock() }}
          title={isBranch ? branchLabel : t('family.stub_show_family_title')}
        >
          {isBranch ? branchLabel : t('family.stub_show')}
        </button>
      </div>
    </div>
  )
}

// ── Main Component ─────────────────────────────────────────────────
export default function FamilyTree({ memorialId, canEdit = false, refreshKey }) {
  const navigate  = useNavigate()
  const { t, lang } = useLanguage()
  const text = (ru, en) => lang === 'en' ? en : ru
  // The legacy drag editor needs a mouse. Never switch touch clients to its reduced graph.
  const [layoutMedia] = useState(() => window.matchMedia('(min-width: 1024px) and (hover: hover) and (pointer: fine)'))
  const [desktop, setDesktop] = useState(layoutMedia.matches)
  const [manualLayout, setClassic] = useState(false)
  const classic = desktop && canEdit && manualLayout
  useEffect(() => {
    function updateLayout() {
      setDesktop(layoutMedia.matches)
      if (!layoutMedia.matches) {
        setClassic(false)
        setEditMode(false)
      }
    }
    layoutMedia.addEventListener('change', updateLayout)
    return () => layoutMedia.removeEventListener('change', updateLayout)
  }, [layoutMedia])
  const canvasRef = useRef(null)
  const [layoutZoom] = useState(() => typeof CSS !== 'undefined' && CSS.supports('zoom', '1'))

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
  const [newPerson, setNewPerson] = useState({ name: '', birth_date: '', death_date: '', living: false, gender: '' })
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
  const selectedRelations = useMemo(() => getSelectedFamilyRelations(graphData, sourceId), [graphData, sourceId])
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
    if (Number(sourceId) > 0 && sid(sourceId) !== sid(memorialId)) memorialsAPI.get(sourceId).then(res => {
      if (active) setSelectedEditable({ id: sid(sourceId), allowed: ['owner', 'editor'].includes(res.data?.current_user_role) })
    }).catch(() => {})
    return () => { active = false }
  }, [sourceId, memorialId])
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
    setFlowError(''); setFlowNotice(''); setRelationGender(''); setFlowMode(!classic && selectedNode?.can_add_card ? 'card' : 'existing'); setRelationPublic(false); setSharedParentSiblingIds([])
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

  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 })
  /** generations = ряды поколений + две линии (демо); pedigree = relatives-tree */
  const [layoutMode] = useState('generations')
  /** Какие семьи сейчас видны в дереве (по фамилии корневого мемориала). Задаётся после загрузки данных. */
  const [visibleFamilies, setVisibleFamilies] = useState([])
  const scopeInitializedForRef = useRef(null)
  const [treeFullscreen, setTreeFullscreen] = useState(false)
  const familyTreeRootRef = useRef(null)
  const dragRef  = useRef(null)
  const pinchRef = useRef(null)

  // ── Edit mode state ────────────────────────────────────────────────
  const [editMode, setEditMode] = useState(false)
  // nodeOverrides: позиции узлов, заданные пользователем вручную {memId: {x, y}}
  const [layoutVersion, setLayoutVersion] = useState(1)
  const [nodeOverrides, _setNodeOverrides] = useState({})
  // Ref для актуального значения без closure-staleness в обработчиках мыши
  const nodeOverridesRef = useRef({})
  const setNodeOverrides = useCallback((updater) => {
    if (typeof updater === 'function') {
      _setNodeOverrides(prev => {
        const next = updater(prev)
        nodeOverridesRef.current = next
        return next
      })
    } else {
      nodeOverridesRef.current = updater
      _setNodeOverrides(updater)
    }
  }, [])

  const nodeDragRef = useRef(null)  // {nodeId, startScreenX, startScreenY, origX, origY}
  // Snap lines shown during node drag: [{axis:'x'|'y', value, extent:[min,max]}]
  const [snapLines, setSnapLines] = useState([])
  const saveTimerRef = useRef(null)
  const [drawingEdge, setDrawingEdge] = useState(null)  // {fromId, curX, curY}
  const [pendingEdgeResult, setPendingEdgeResult] = useState(null)
  const [pendingEdgeError, setPendingEdgeError] = useState('')
  const [pendingEdge, setPendingEdge] = useState(null)  // {fromId, toId}
  const [pendingEdgeForm, setPendingEdgeForm] = useState({ relationship_type: '', custom_label: '', notes: '', nickname_for_visitor: '' })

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
        classic ? familyAPI.getFullTree(memorialId, 6) : familyAPI.getFullTree(memorialId, 2, true),
        familyAPI.getRelationships(memorialId),
        memorialsAPI.get(memorialId).catch(() => null),
      ])
      if (version !== revision.current) return
      setMemorialTitle(memRes?.data?.name || '')
      const graph = fullRes.data
      setGraphData(graph)
      if (scopeInitializedForRef.current !== memorialId) {
        const rootNode = graph?.nodes?.find((n) => n.memorial_id === graph.root_id)
        setVisibleFamilies(rootNode ? [getFamilyOfNode(rootNode)] : ['Kelly'])
        scopeInitializedForRef.current = memorialId
      }
      setRelationships(Array.isArray(relsRes.data) ? relsRes.data : [])
      // Загрузка сохранённых позиций узлов из БД
      const layout = memRes?.data?.tree_layout_json
      setLayoutVersion(layout?.version || 1)
      if (layout?.version === 3 && layout?.algorithm === 'family-blocks-v1' && layout?.nodePositions && typeof layout.nodePositions === 'object') {
        setNodeOverrides(layout.nodePositions)
      } else {
        setNodeOverrides({})
      }
    } catch (err) {
      if (version !== revision.current) return
      console.error('Error loading family tree:', err)
      if (!options.background) { setGraphData(null); setRelationships([]) }
      setFlowError(lang === 'en' ? 'Could not load the family tree. Reload the page to try again.' : 'Не удалось загрузить семейное дерево. Обновите страницу, чтобы повторить.')
    } finally {
      if (version === revision.current) setLoading(false)
    }
  }, [memorialId, setNodeOverrides, lang, classic])

  useEffect(() => { loadData({ background: scopeInitializedForRef.current === memorialId }) }, [loadData, refreshKey, memorialId])

  /** Граф, отфильтрованный по visibleFamilies. Чужие узлы на границе — stubs. */
  const displayGraph = useMemo(() => {
    if (!classic || !graphData?.nodes?.length) return null
    return filterGraphToScope(graphData, visibleFamilies)
  }, [classic, graphData, visibleFamilies])

  // ── Derived data ───────────────────────────────────────────────
  // Map id → memorial object for fast lookup
  const nodeMap = useMemo(() => {
    if (!displayGraph?.nodes) return {}
    return Object.fromEntries(displayGraph.nodes.map(n => [sid(n.memorial_id), n]))
  }, [displayGraph])

  const clusterTheme = useMemo(
    () => buildSurnameClusterStyles(displayGraph?.nodes || []),
    [displayGraph?.nodes]
  )



  // relatives-tree layout
  const treeData = useMemo(() => {
    if (!displayGraph?.nodes?.length) return null
    try {
      const libNodes = toLibNodes(displayGraph.nodes, displayGraph.edges)
      return calcTree(libNodes, {
        rootId: sid(displayGraph.root_id),
        placeholders: true,
      })
    } catch (e) {
      console.error('calcTree error', e)
      return null
    }
  }, [displayGraph])

  // Relationship labels (BFS from root)
  const relLabels = useMemo(() => selectedKinshipLabels(graphData, sourceId, lang), [graphData, sourceId, lang])

  // singleFamilyMode: одна семья видна полностью — центрируем всё в одну колонку
  const singleFamilyMode = visibleFamilies.length === 1

  const genLayout = useMemo(() => {
    if (!displayGraph?.nodes?.length) return null
    try {
      return buildGenerationLayout(displayGraph, singleFamilyMode)
    } catch (e) {
      console.error('buildGenerationLayout', e)
      return null
    }
  }, [displayGraph, singleFamilyMode])

  // Позиции узлов: авто-layout + ручные корректировки пользователя
  const effectivePositions = useMemo(() => {
    return resolveTreePositions(genLayout, nodeOverrides, layoutVersion >= 2)
  }, [genLayout, nodeOverrides, layoutVersion])

  // Refs для использования в mousemove без stale-closure
  const effectivePositionsRef = useRef(null)
  useEffect(() => { effectivePositionsRef.current = effectivePositions }, [effectivePositions])
  const genLayoutRef = useRef(null)
  useEffect(() => { genLayoutRef.current = genLayout }, [genLayout])

  const bridgeNodeIds = useMemo(() => {
    if (!displayGraph?.edges || !genLayout?.lineage) return new Set()
    const s = new Set()
    for (const e of displayGraph.edges) {
      if (
        isCrossFamilySpouseEdge(
          e,
          genLayout.lineage,
          displayGraph.nodes,
          genLayout.memorialClusterStyle
        )
      ) {
        s.add(sid(e.source))
        s.add(sid(e.target))
      }
    }
    return s
  }, [displayGraph, genLayout])

  const orthoConnectorLines = useMemo(() => {
    if (layoutMode !== 'generations' || !effectivePositions || !displayGraph?.edges) return []
    return buildOrthogonalConnectors({
      edges: displayGraph.edges,
      positions: effectivePositions,
      nodeSize: genLayout?.nodeSize,
      lineageMap: genLayout?.lineage,
      nodes: displayGraph.nodes,
      memorialClusterStyle: genLayout?.memorialClusterStyle,
    }).lines
  }, [layoutMode, effectivePositions, genLayout, displayGraph?.edges, displayGraph?.nodes])

  const spouseMarriageMarkers = useMemo(() => {
    if (layoutMode !== 'generations' || !effectivePositions || !displayGraph?.edges) return []
    return getSpouseMarriageMarkers({
      edges: displayGraph.edges,
      positions: effectivePositions,
      nodeSize: genLayout?.nodeSize,
      lineageMap: genLayout?.lineage,
      nodes: displayGraph.nodes,
      memorialClusterStyle: genLayout?.memorialClusterStyle,
    })
  }, [layoutMode, effectivePositions, genLayout, displayGraph?.edges, displayGraph?.nodes])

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

  // Re-fit tree when entering/exiting fullscreen — use bounding-box fit for accuracy
  useEffect(() => {
    if (!canvasRef.current) return
    const tid = setTimeout(() => {
      if (!canvasRef.current) return
      if (layoutMode === 'generations' && genLayout) {
        const next = fitNodesBoundingBox(canvasRef.current, effectivePositionsRef.current, genLayout.nodeSize)
          ?? fitInnerInViewport(canvasRef.current, genLayout.canvas.width, genLayout.canvas.height)
        if (next) setTransform(next)
      } else if (treeData) {
        const innerW = treeData.canvas.width * HW
        const innerH = treeData.canvas.height * HH
        const next = fitInnerInViewport(canvasRef.current, innerW, innerH)
        if (next) setTransform(next)
      }
    }, 350)
    return () => clearTimeout(tid)
  }, [treeFullscreen, layoutMode, genLayout, treeData])

  // (connectedFamilies panel removed — replaced by stub nodes + unlock buttons)

  // Canvas pixel size
  const canvasW = useMemo(() => {
    if (layoutMode === 'generations' && genLayout) return genLayout.canvas.width
    return treeData ? treeData.canvas.width * HW : 800
  }, [layoutMode, genLayout, treeData])

  const canvasH = useMemo(() => {
    if (layoutMode === 'generations' && genLayout) return genLayout.canvas.height
    return treeData ? treeData.canvas.height * HH : 400
  }, [layoutMode, genLayout, treeData])

  // Initial view: fit whole tree to actual node bounding box
  // NOTE: effectivePositions intentionally NOT in deps — changes on every drag.
  useEffect(() => {
    if (!canvasRef.current || !displayGraph?.root_id) return
    if (layoutMode === 'generations' && genLayout) {
      const next = fitNodesBoundingBox(canvasRef.current, effectivePositionsRef.current, genLayout.nodeSize)
        ?? fitInnerInViewport(canvasRef.current, genLayout.canvas.width, genLayout.canvas.height)
      if (next) setTransform(next)
      return
    }
    if (!treeData) return
    const innerW = treeData.canvas.width * HW
    const innerH = treeData.canvas.height * HH
    const next = fitInnerInViewport(canvasRef.current, innerW, innerH)
    if (next) setTransform(next)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutMode, genLayout, treeData, displayGraph?.root_id, memorialId])

  const fitWholeTree = useCallback(() => {
    if (!canvasRef.current) return
    if (layoutMode === 'generations' && genLayout) {
      const next = fitNodesBoundingBox(canvasRef.current, effectivePositionsRef.current, genLayout.nodeSize)
        ?? fitInnerInViewport(canvasRef.current, genLayout.canvas.width, genLayout.canvas.height)
      if (next) setTransform(next)
      return
    }
    if (!displayGraph || !treeData) return
    const innerW = treeData.canvas.width * HW
    const innerH = treeData.canvas.height * HH
    const next = fitInnerInViewport(canvasRef.current, innerW, innerH)
    if (next) setTransform(next)
  }, [layoutMode, genLayout, displayGraph, treeData])

  const centerOnThisPerson = useCallback(() => {
    if (!displayGraph?.root_id || !canvasRef.current) return
    if (layoutMode === 'generations' && effectivePositions) {
      const p = effectivePositions[sid(displayGraph.root_id)]
      if (!p) return
      const el = canvasRef.current
      const cw = el.offsetWidth
      const ch = el.offsetHeight
      setTransform({ x: cw / 2 - p.cx, y: ch / 2 - p.cy, scale: 1 })
      return
    }
    if (!treeData) return
    const rootNode = treeData.nodes.find(n => n.id === sid(displayGraph.root_id))
    const next = centerRootInViewport(canvasRef.current, rootNode)
    if (next) setTransform(next)
  }, [layoutMode, effectivePositions, displayGraph?.root_id, treeData])

  const focusSelectedPerson = () => {
    const el = canvasRef.current
    if (!el) return
    if (layoutMode === 'generations') {
      const position = effectivePositionsRef.current?.[sid(sourceId)]
      if (position) setTransform({ x: el.offsetWidth / 2 - position.cx, y: el.offsetHeight / 2 - position.cy, scale: 1 })
    } else {
      const node = treeData?.nodes?.find(n => n.id === sid(sourceId))
      const next = node && centerRootInViewport(el, node)
      if (next) setTransform(next)
    }
  }

  // ── Edit mode: layout save + drag + draw ───────────────────────
  const saveLayout = useCallback((overrides) => {
    // Capture the page and the exact snapshot, including an intentional reset to {}.
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current.timer)
    const flush = () => {
      saveTimerRef.current = null
      memorialsAPI.update(memorialId, {
        tree_layout_json: { nodePositions: overrides, version: 3, algorithm: 'family-blocks-v1' }
      }).catch(err => console.error('Failed to save tree layout:', err))
    }
    saveTimerRef.current = { timer: setTimeout(flush, 400), flush }
  }, [memorialId])

  useEffect(() => () => {
    const pending = saveTimerRef.current
    if (pending) {
      clearTimeout(pending.timer)
      pending.flush()
    }
  }, [memorialId])

  const handleNodeDragStart = useCallback((memId, e) => {
    if (drawingEdge) return  // не начинать drag узла во время рисования связи
    e.preventDefault()
    setLayoutVersion(3)
    setNodeOverrides(Object.fromEntries(Object.entries(effectivePositions).map(([id, p]) => [id, {x:p.x,y:p.y}])))
    const pos = effectivePositions[String(memId)]
    if (!pos) return
    nodeDragRef.current = {
      nodeId: String(memId),
      startScreenX: e.clientX,
      startScreenY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    }
  }, [effectivePositions, drawingEdge, setNodeOverrides])

  const handlePortDragStart = useCallback((memId) => {
    const pos = effectivePositions[String(memId)]
    if (!pos) return
    setDrawingEdge({
      fromId: String(memId),
      curX: pos.cx,
      curY: pos.cy,
    })
  }, [effectivePositions])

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

  const handleCreatePendingEdge = async () => {
    if (!pendingEdge || pendingEdgeResult || !pendingEdgeForm.relationship_type || (pendingEdgeForm.relationship_type === 'custom' && !pendingEdgeForm.custom_label.trim())) return
    setSubmitting(true)
    setPendingEdgeError('')
    try {
      await prepareRelativeGender(memorialsAPI,pendingEdge.toId,pendingEdgeForm.target_gender,lang)
      const response = await familyAPI.createRelationship(pendingEdge.fromId, {
        related_memorial_id: parseInt(pendingEdge.toId),
        relationship_type: pendingEdgeForm.relationship_type,
        custom_label: pendingEdgeForm.custom_label || undefined,
        notes: pendingEdgeForm.notes || undefined,
        nickname_for_visitor: pendingEdgeForm.nickname_for_visitor || undefined,
        is_public: false,
      })
      const notice = response.data?.status === 'pending'
        ? text('Запрос отправлен владельцу второй страницы. Связь появится после подтверждения.', 'Request sent to the other page owner. The relationship will appear after approval.')
        : text('Родственная связь сохранена в обе стороны.', 'Relationship saved in both directions.')
      suggestFamilyLinks(pendingEdge.fromId, pendingEdge.toId, pendingEdgeForm.relationship_type, pendingEdgeForm.target_gender, nodeMap[pendingEdge.toId]?.name, response.data?.status === 'pending', false)
      setPendingEdgeResult(notice)
      setFlowNotice(notice)
      await Promise.all([loadRequests(), loadData({ background: true })])
    } catch (err) {
      setPendingEdgeError(err.relationshipExplanation ? err.message : typeof err.response?.data?.detail === 'string' ? err.response.data.detail : t('family.add_error'))
    } finally {
      setSubmitting(false)
    }
  }

  // ── Pan / zoom ─────────────────────────────────────────────────
  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const onWheel = (e) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const px = e.clientX - rect.left
      const py = e.clientY - rect.top
      const delta = e.deltaY > 0 ? -0.1 : 0.1
      setTransform(prev => {
        const next = snapTreeScale(prev.scale + delta * prev.scale)
        const ratio = next / prev.scale
        return { x: px - ratio * (px - prev.x), y: py - ratio * (py - prev.y), scale: next }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [loading, classic])

  const onMouseDown = useCallback((e) => {
    if (e.target.closest('.ft-node')) return
    dragRef.current = { startX: e.clientX, startY: e.clientY, startTX: transform.x, startTY: transform.y }
    e.currentTarget.style.cursor = 'grabbing'
  }, [transform])

  const SNAP_THRESHOLD = 8  // px in canvas coordinates

  const onMouseMove = useCallback((e) => {
    // Drag узла в edit mode
    if (nodeDragRef.current) {
      const { nodeId, startScreenX, startScreenY, origX, origY } = nodeDragRef.current
      const dx = (e.clientX - startScreenX) / transform.scale
      const dy = (e.clientY - startScreenY) / transform.scale
      let rawX = origX + dx
      let rawY = origY + dy

      // Snap lines: compare center of dragged node with other nodes' centers

      const allPositions = effectivePositionsRef.current
      if (allPositions && !e.altKey) {
        const nw = genLayoutRef.current?.nodeSize?.w ?? 90
        const nh = genLayoutRef.current?.nodeSize?.h ?? 148
        const dragCX = rawX + nw / 2
        const dragCY = rawY + nh / 2
        const lines = []
        let snapX = null, snapY = null

        for (const [id, pos] of Object.entries(allPositions)) {
          if (id === nodeId) continue
          const ox = pos.cx ?? (pos.x + nw / 2)
          const oy = pos.cy ?? (pos.y + nh / 2)

          // Horizontal snap (same Y center)
          if (Math.abs(dragCY - oy) < SNAP_THRESHOLD / transform.scale) {
            if (snapY === null || Math.abs(dragCY - oy) < Math.abs(dragCY - snapY)) snapY = oy
          }
          // Vertical snap (same X center)
          if (Math.abs(dragCX - ox) < SNAP_THRESHOLD / transform.scale) {
            if (snapX === null || Math.abs(dragCX - ox) < Math.abs(dragCX - snapX)) snapX = ox
          }
        }

        if (snapY !== null) {
          rawY = snapY - nh / 2
          lines.push({ axis: 'y', value: snapY })
        }
        if (snapX !== null) {
          rawX = snapX - nw / 2
          lines.push({ axis: 'x', value: snapX })
        }
        setSnapLines(lines)
      } else { setSnapLines([]) }

      setNodeOverrides(prev => ({
        ...prev,
        [nodeId]: { x: rawX, y: rawY }
      }))
      return
    }
    // Рисование связи
    if (drawingEdge) {
      const rect = canvasRef.current?.getBoundingClientRect()
      if (!rect) return
      setDrawingEdge(prev => ({
        ...prev,
        curX: (e.clientX - rect.left - transform.x) / transform.scale,
        curY: (e.clientY - rect.top  - transform.y) / transform.scale,
      }))
      return
    }
    // Pan
    if (!dragRef.current) return
    const { startTX, startTY, startX, startY } = dragRef.current
    setTransform(prev => ({ ...prev, x: startTX + e.clientX - startX, y: startTY + e.clientY - startY }))
  }, [transform, drawingEdge, setNodeOverrides])

  const onMouseUp = useCallback((e) => {
    // Drag узла: сохраняем финальные позиции
    if (nodeDragRef.current) {
      nodeDragRef.current = null
      setSnapLines([])
      saveLayout(nodeOverridesRef.current)
      e.currentTarget.style.cursor = editMode ? 'default' : 'grab'
      return
    }
    // Рисование связи: проверяем, не отпущена ли мышь над узлом
    if (drawingEdge) {
      const nodeEl = e.target.closest('[data-memorial-id]')
      if (nodeEl) {
        const toId = nodeEl.getAttribute('data-memorial-id')
        if (toId && toId !== drawingEdge.fromId) {
          setPendingEdgeResult(null); setPendingEdgeError('')
          setPendingEdge({ fromId: drawingEdge.fromId, toId })
          setPendingEdgeForm({ relationship_type: '', custom_label: '', notes: '', nickname_for_visitor: '', target_gender: nodeMap[toId]?.gender || nodeMap[toId]?.voice_gender || '' })
        }
      }
      setDrawingEdge(null)
      return
    }
    // Pan end
    dragRef.current = null
    e.currentTarget.style.cursor = 'grab'
  }, [drawingEdge, editMode, saveLayout, nodeMap])

  const onTouchStart = useCallback((e) => {
    if (e.touches.length === 1) {
      const t0 = e.touches[0]
      dragRef.current = { startX: t0.clientX, startY: t0.clientY, startTX: transform.x, startTY: transform.y }
    } else if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX
      const dy = e.touches[0].clientY - e.touches[1].clientY
      pinchRef.current = {
        dist: Math.hypot(dx, dy), scale: transform.scale,
        tx: transform.x, ty: transform.y,
        cx: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        cy: (e.touches[0].clientY + e.touches[1].clientY) / 2,
      }
      dragRef.current = null
    }
  }, [transform])

  const onTouchMove = useCallback((e) => {
    e.preventDefault()
    if (e.touches.length === 1 && dragRef.current) {
      const t0 = e.touches[0]
      const { startTX, startTY, startX, startY } = dragRef.current
      setTransform(prev => ({ ...prev, x: startTX + t0.clientX - startX, y: startTY + t0.clientY - startY }))
    } else if (e.touches.length === 2 && pinchRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX
      const dy = e.touches[0].clientY - e.touches[1].clientY
      const ratio = Math.hypot(dx, dy) / pinchRef.current.dist
      const next = snapTreeScale(pinchRef.current.scale * ratio)
      const sr = next / pinchRef.current.scale
      const rect = canvasRef.current.getBoundingClientRect()
      const px = pinchRef.current.cx - rect.left
      const py = pinchRef.current.cy - rect.top
      setTransform({ x: px - sr * (px - pinchRef.current.tx), y: py - sr * (py - pinchRef.current.ty), scale: next })
    }
  }, [])

  const onTouchEnd = useCallback(() => { dragRef.current = null; pinchRef.current = null }, [])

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
          const res = await memorialsAPI.create({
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

  // ── Render ─────────────────────────────────────────────────────
  if (loading) return <div className="loading">{t('family.loading')}</div>

  const showGenerations = !!genLayout

  const hasTree = !!displayGraph?.nodes?.length && showGenerations
  const oak = !classic && !!graphData?.nodes?.length

  return (
    <div
      ref={familyTreeRootRef}
      className={`family-tree${treeFullscreen ? ' family-tree--fullscreen' : ''}`}
    >
      {/* Header */}
      <div className="tree-header">
        <h2>{t('family.title')}</h2>
        <div className="tree-header-actions">
          {classic && <button type="button" className="btn" onClick={() => { setEditMode(false); setClassic(false) }}>{text('К дереву', 'Back to tree')}</button>}
          {classic && graphData?.nodes?.length > 0 && (
            <span className="tree-layout-label">{displayGraph?._branchScope?text('По поколениям','By generation'):t('family.layout_generations')}</span>
          )}
          {hasTree && (
            <span className="tree-node-count">
              {t('family.people_count')(displayGraph.nodes.length)}
            </span>
          )}
        </div>
      </div>
      {/* Unlock bar — скрыт в generation-mode (multi-family layout ещё не поддерживается) */}
      {!showGenerations && displayGraph?._lockedFamilies?.length > 0 && (
        <div className="ft-unlock-bar">
          <span className="ft-unlock-bar__hint">
            {t('family.unlock_hint') || 'Connected families:'}
          </span>
          {displayGraph._lockedFamilies.map(fam => (
            <button
              key={fam}
              className="ft-unlock-btn"
              style={{ '--family-color': FAMILY_CONFIG[fam]?.color || '#c8a97e' }}
              onClick={() => setVisibleFamilies(prev => [...prev, fam])}
            >
              + {fam} Family
            </button>
          ))}
        </div>
      )}
      {showGenerations && genLayout && (
        <>
          <div className="ft-gen-legend" aria-hidden={false}>
            {(genLayout.clusterLegend || []).map((c) => (
              <span
                key={c.key}
                className="ft-leg ft-leg--cluster"
                style={{
                  borderColor: c.border,
                  background: c.pillBg,
                  color: c.textColor,
                }}
              >
                {c.key === genLayout.otherSurnameKey ? t('family.cluster_other') : c.key}
              </span>
            ))}
            <span className="ft-leg ft-leg--gold">♥ {text('Супруги','Spouses')}</span>
          </div>
          <p className="tree-controls-hint ft-gen-hint">{text('Каждый ряд — одно поколение: родители выше детей. Нажмите на человека, чтобы увидеть родственные подписи относительно него.','Each row is a generation: parents are above children. Select a person to see relationships relative to them.')}</p>
          <details className="ft-gen-help">
            <summary className="ft-gen-help-summary">{t('family.gen_legend_expand')}</summary>
            <div className="ft-gen-help-body ft-visual-guide">
              <div><span aria-hidden="true">👤</span><p>{text('Круг — человек. Нажмите, чтобы увидеть его связи.','A circle is a person. Select it to see relationships.')}</p></div>
              <div><span aria-hidden="true">♥ ─</span><p>{text('Линия с сердцем соединяет супругов. Общие дети сами по себе не означают брак.','A heart connects spouses. Shared children alone do not imply marriage.')}</p></div>
              <div><span aria-hidden="true">┬<br/>│ ↓</span><p>{text('Линия сверху вниз: родители → дети. Старшее поколение выше.','A downward line connects parents to children. Older generations are above.')}</p></div>
              <div><span aria-hidden="true">┌─┐</span><p>{text('Скобка соединяет братьев и сестёр одного поколения.','A bracket connects siblings in the same generation.')}</p></div>
              <div><span aria-hidden="true">◎</span><p>{text('Двойное кольцо — выбранный человек. Подписи «мать», «дядя» и другие относятся к нему.','A double ring marks the selected person. Relationship labels are relative to them.')}</p></div>
              <div><span aria-hidden="true">● ●</span><p>{text('Цвет ободка соответствует фамилии в легенде. Разные фамилии не меняют уровень поколения.','Ring colors correspond to surnames in the legend, not generation levels.')}</p></div>
            </div>
          </details>
        </>
      )}
      {hasTree && layoutMode === 'pedigree' && (
        <p className="tree-controls-hint">{t('family.tree_controls')}</p>
      )}

      {/* Add form (editor/owner only) */}
      {flowError && <div className="ft-flow-error" role="alert">{flowError}{createdPerson && <span> {text('Страница уже создана. Повторите сохранение связи или откройте её:', 'The page has been created. Retry saving the relationship or open it:')} <button type="button" onClick={() => navigate(`/memorials/${createdPerson.id}`)}>{createdPerson.name}</button></span>}</div>}
      {flowNotice && <p className="ft-flow-notice" role="status">{flowNotice}</p>}
      {siblingParentSuggestions.length > 0 && <section className="ft-request-inbox" role="status"><h3>{text('Связать с теми же родителями?', 'Connect to the same parents?')}</h3>{siblingParentSuggestions.map(proposal => <div key={`${proposal.childId}:${proposal.parent.memorial_id}`}><p>{proposal.parent.name} — {text('также', 'also')} {kinshipName('parent', proposal.parent, lang).toLowerCase()} {proposal.childName}?</p><button type="button" className="btn btn-primary" disabled={submitting} onClick={() => connectSiblingParent(proposal)}>{text('Да, связать', 'Yes, connect')}</button></div>)}<button type="button" className="btn" disabled={submitting} onClick={() => setSiblingParentSuggestions([])}>{text('Пропустить', 'Skip')}</button></section>}
      {coParentSuggestion && !sharedParentTarget && !siblingParentSuggestions.length && <section className="ft-request-inbox"><h3>{text('Уточните связь между родителями','Confirm the parents’ relationship')}</h3><p>{text('Общие дети не означают, что родители состояли в браке. Подтвердите только известную вам связь или пропустите.','Shared children do not imply marriage. Confirm only what you know or skip.')}</p>{coParentSuggestion.candidates.map(node=><div key={node.memorial_id}><p>{coParentSuggestion.name} — {kinshipName('spouse',coParentSuggestion,lang).toLowerCase()} {memorialName(node)}?</p><button type="button" className="btn btn-primary" disabled={submitting} onClick={()=>connectCoParents(node.memorial_id)}>{text('Да, связать как супругов','Yes, connect as spouses')}</button></div>)}<button type="button" className="btn" disabled={submitting} onClick={skipCoParents}>{text('Пропустить','Skip')}</button></section>}
      {sharedParentTarget && <section className="ft-request-inbox"><h3>{sharedParentTarget.pending ? text('Запрос отправлен. Уточните связь с братьями и сёстрами.', 'Request sent. Confirm relationships with siblings.') : `${text('Связь сохранена:', 'Relationship saved:')} ${kinshipName('parent', sharedParentTarget, lang).toLowerCase()}. ${text('Уточните связь с братьями и сёстрами.', 'Confirm relationships with siblings.')}`}</h3><p className="form-hint">{text('Отметьте только известные вам связи. Выбор не означает, что у этих людей оба родителя общие.', 'Select only relationships you know. This does not imply both parents are shared.')}</p>{sharedParentTarget.siblings.map(({ node }) => <label className="ft-checkbox" key={node.memorial_id}><input type="checkbox" disabled={submitting} checked={sharedParentSiblingIds.includes(node.memorial_id)} onChange={e => setSharedParentSiblingIds(ids => e.target.checked ? [...ids, node.memorial_id] : ids.filter(id => id !== node.memorial_id))} />{sharedParentTarget.name} — {`${text('также', 'also a')} ${kinshipName('parent',sharedParentTarget,lang).toLowerCase()}`} {node.name}?</label>)}<div className="ft-flow-modes"><button type="button" disabled={submitting || !sharedParentSiblingIds.length} onClick={shareSavedParent}>{submitting ? t('common.saving') : text('Связать выбранных', 'Link selected people')}</button><button type="button" disabled={submitting} onClick={() => setSharedParentTarget(null)}>{text('Пропустить', 'Skip')}</button></div></section>}
      {!oak && sourceCanEdit && !showAddForm && !editMode && !treeFullscreen && (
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
            {!classic && selectedNode?.can_add_card && <button type="button" disabled={submitting || !!createdPerson} aria-pressed={flowMode === 'card'} onClick={()=>{setFlowMode('card');setFlowError('')}}>{text('Карточка · бесплатно','Free card')}</button>}
            {!selectedNode?.is_card && <><button type="button" disabled={submitting || !!createdPerson} aria-pressed={flowMode === 'existing'} onClick={() => { setFlowMode('existing'); setFlowError('') }}>{text('Найти страницу', 'Find a page')}</button>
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
          <div className="ft-flow-modes"><button type="submit" className="btn btn-primary" disabled={submitting || !formData.relationship_type || (flowMode === 'existing' ? !formData.related_memorial_id : !newPerson.name.trim() && !createdPerson)}>{submitting ? t('common.saving') : flowMode === 'card' ? text('Добавить карточку','Add card') : text('Подтвердить связь', 'Confirm relationship')}</button><button type="button" disabled={submitting} onClick={() => setShowAddForm(false)}>{t('common.cancel')}</button></div>
        </form>
      )}
      {requests.filter(r => r.status === 'pending').length > 0 && <section className="ft-request-inbox"><h3>{text('Запросы родственных связей', 'Relationship requests')}</h3>{requests.filter(r => r.status === 'pending').map(r => <div key={r.id} className="ft-request-item"><span>{r.related_memorial_name} — {relationName(r.relationship_type)} {text('для', 'of')} {r.memorial_name}. <small>{r.can_respond ? text('Ожидает вашего решения', 'Awaiting your decision') : text('Ожидает подтверждения владельца', 'Awaiting owner approval')}</small></span><small>{r.is_public ? text('Связь будет публичной, если обе страницы публичны.', 'The link will be public if both pages are public.') : text('Связь доступна участникам с доступом к страницам.', 'The link is visible to page participants.')}</small>{r.can_respond ? <div><button type="button" disabled={requestBusy === r.id} onClick={() => respondToRequest(r.id, 'accept')}>{text('Принять', 'Accept')}</button><button type="button" disabled={requestBusy === r.id} onClick={() => respondToRequest(r.id, 'reject')}>{text('Отклонить', 'Reject')}</button></div> : <button type="button" disabled={requestBusy === r.id} onClick={() => respondToRequest(r.id, 'cancel')}>{text('Отменить запрос', 'Cancel request')}</button>}</div>)}</section>}

      {/* Pending edge modal — создание связи через визуальное рисование */}
      {pendingEdge && (
        <div className="ft-pending-edge-overlay">
          <div className="ft-pending-edge-modal" role="dialog" aria-modal="true" aria-label={t('family.connect_title')} onClick={e => e.stopPropagation()}>
            <div className="ft-pending-edge-header">
              <h4>{t('family.connect_title') || 'Connect memorials'}</h4>
              <button type="button" disabled={submitting} className="ft-pending-edge-close" onClick={() => setPendingEdge(null)}>✕</button>
            </div>
            <p>{nodeMap[pendingEdge.fromId]?.name} ↔ {nodeMap[pendingEdge.toId]?.name}</p>
            {pendingEdgeResult ? <div role="status"><p>{pendingEdgeResult}</p><button type="button" className="btn btn-primary" onClick={() => setPendingEdge(null)}>{text('Готово', 'Done')}</button></div> : <>
            {pendingEdgeError && <p className="auth-error" role="alert">{pendingEdgeError}</p>}
            <div className="form-group"><label htmlFor="ft-pending-type">{t('family.form_type')}</label><RelationshipTypeSelect id="ft-pending-type" type={pendingEdgeForm.relationship_type} gender={pendingEdgeForm.target_gender} disabled={submitting} onChange={o=>setPendingEdgeForm(f=>({...f,relationship_type:o.type,target_gender:o.gender||'',custom_label:''}))}/></div>
            {pendingEdgeForm.relationship_type === 'custom' && (
              <div className="form-group">
                <label>{t('family.form_custom_label')} *</label>
                <input
                  type="text"
                  value={pendingEdgeForm.custom_label}
                  onChange={e => setPendingEdgeForm(f => ({ ...f, custom_label: e.target.value }))}
                  required
                  maxLength={100}
                  placeholder={t('family.form_custom_label_placeholder')}
                />
              </div>
            )}
            <div className="form-group">
              <label>{t('family.form_nickname') || 'How did they address you?'} <span className="form-optional">{t('common.optional') || 'optional'}</span></label>
              <input
                type="text"
                value={pendingEdgeForm.nickname_for_visitor}
                onChange={e => setPendingEdgeForm(f => ({ ...f, nickname_for_visitor: e.target.value }))}
                maxLength={100}
                placeholder={t('family.form_nickname_placeholder') || 'e.g. Lyoshik, sunshine, grandson…'}
              />
              <span className="form-hint">{t('family.form_nickname_hint') || 'The avatar will use this name when chatting with you'}</span>
            </div>
            <p className="form-hint">{text('Выбранный тип описывает второго человека по отношению к первому.', 'The selected type describes the second person in relation to the first.')}</p>
            <div className="ft-pending-edge-actions">
              <button type="button" className="btn btn-primary" onClick={handleCreatePendingEdge} disabled={submitting || !pendingEdgeForm.relationship_type || (pendingEdgeForm.relationship_type === 'custom' && !pendingEdgeForm.custom_label.trim())}>
                {submitting ? t('common.saving') : t('family.add_submit')}
              </button>
              <button type="button" disabled={submitting} className="btn" onClick={() => setPendingEdge(null)}>
                {t('common.cancel')}
              </button>
            </div>
            </>}
          </div>
        </div>
      )}

      {/* Empty state */}
      {!hasTree && !oak && !flowError && (
        <div className="ft-empty">
          <div className="ft-empty-title">{t('family.empty_title')}</div>
          <div className="ft-empty-hint">{t('family.empty_hint')}</div>
        </div>
      )}

      {oak && <FamilyOak onPath={showPath} onRefresh={async id => {
        if (id) await showPath(id)
        else { selectPerson(memorialId); await loadData({background:true}) }
      }} onConvert={id=>navigate(`/memorials/${id}?tab=family`)} onExpand={expandBranch} key={memorialId} graph={graphData} selected={sourceId} labels={relLabels}
        onSelect={selectPerson} onOpen={() => navigate(`/memorials/${sourceId}?tab=media`)}
        onAdd={sourceCanEdit && !showAddForm ? beginLink : null}
        fullscreen={treeFullscreen} onFullscreen={toggleTreeFullscreen}
        onClassic={desktop && canEdit ? () => setClassic(true) : null} />}

      {/* Tree canvas */}
      {hasTree && (
        <div className="ft-tree-and-panel"><div className="ft-canvas-wrap">
        <div
          className="tree-canvas"
          ref={canvasRef}
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onMouseUp={onMouseUp}
          onMouseLeave={onMouseUp}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
        >
          <div
            className="tree-canvas-inner"
            style={{
              width: canvasW,
              height: canvasH,
              ...treeViewportStyle(transform, layoutZoom, window.devicePixelRatio),
            }}
          >
            {/* Connectors — library gives us axis-aligned segments as [x1,y1,x2,y2] grid coords */}
            {layoutMode === 'generations' && genLayout ? (
              <>
                <svg
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: canvasW,
                    height: canvasH,
                    pointerEvents: 'none',
                    overflow: 'visible',
                  }}
                >
                  {/* Generation row labels */}
                  {genLayout.genBands && Object.entries(genLayout.genBands).map(([g, band]) => {
                    const labelX = (genLayout.labelAreaX || 0) + (genLayout.labelAreaW || 120) - 8
                    const midY = band.top + band.height / 2
                    return (
                      <g key={`gen-label-${g}`} className="ft-gen-row-label">
                        {/* Horizontal divider line */}
                        {Number(g) > 0 && (
                          <line
                            x1={genLayout.labelAreaX || 0}
                            y1={band.top - (36 / 2)}
                            x2={canvasW}
                            y2={band.top - (36 / 2)}
                            stroke="rgba(255,255,255,0.06)"
                            strokeWidth={1}
                          />
                        )}
                        {/* Gen number pill */}
                        <rect
                          x={labelX - 28}
                          y={midY - 18}
                          width={36}
                          height={20}
                          rx={4}
                          fill="rgba(255,255,255,0.05)"
                          stroke="rgba(255,255,255,0.1)"
                          strokeWidth={1}
                        />
                        <text
                          x={labelX - 10}
                          y={midY - 3}
                          textAnchor="middle"
                          fill="rgba(255,255,255,0.45)"
                          fontSize={10}
                          fontFamily="Inter, sans-serif"
                          fontWeight="600"
                          letterSpacing="0.04em"
                        >
                          {`G${band.genIndex}`}
                        </text>
                        {/* Decade label */}
                        {band.decade && (
                          <text
                            x={labelX - 10}
                            y={midY + 12}
                            textAnchor="middle"
                            fill="rgba(255,255,255,0.25)"
                            fontSize={9}
                            fontFamily="Inter, sans-serif"
                          >
                            {band.decade}
                          </text>
                        )}
                      </g>
                    )
                  })}
                  {/* laneGapBands removed — caused stray pixel artifacts at low opacity */}
                  {orthoConnectorLines.map((ln) => (
                    <line
                      key={ln.key}
                      x1={ln.x1}
                      y1={ln.y1}
                      x2={ln.x2}
                      y2={ln.y2}
                      stroke={ln.stroke}
                      strokeWidth={ln.strokeWidth}
                      strokeDasharray={ln.strokeDasharray}
                      strokeLinecap="round"
                    />
                  ))}
                  {spouseMarriageMarkers.map((m) => (
                    <g key={m.key} className="ft-marriage-marker">
                      <title>
                        {m.pairTitle
                          ? `${m.pairTitle} — ${m.isExSpouse ? t('family.ex_spouse') || 'Ex-spouse' : t('family.marriage_rings_title')}`
                          : t('family.marriage_rings_title')}
                      </title>
                      {/* Pill background */}
                      <rect
                        x={m.mx - 14}
                        y={m.y - 11}
                        width={28}
                        height={22}
                        rx={11}
                        fill="rgba(15,12,8,0.92)"
                        stroke={m.isExSpouse ? 'rgba(180,80,80,0.8)' : m.leftRingStroke}
                        strokeWidth={1.5}
                        strokeDasharray={m.isExSpouse ? '3 2' : undefined}
                      />
                      {/* ♥ or 💔 */}
                      <text
                        x={m.mx}
                        y={m.y + 6}
                        textAnchor="middle"
                        fontSize={m.isExSpouse ? 12 : 14}
                        fill={m.isExSpouse ? 'rgba(180,80,80,0.9)' : m.leftRingStroke}
                        fontFamily="serif"
                      >
                        {m.isExSpouse ? '💔' : '♥'}
                      </text>
                    </g>
                  ))}
                  {/* Snap lines — shown during node drag in edit mode */}
                  {editMode && snapLines.map((ln, i) => (
                    ln.axis === 'y' ? (
                      <line
                        key={`snap-${i}`}
                        x1={0} y1={ln.value} x2={canvasW} y2={ln.value}
                        stroke="rgba(99,210,255,0.7)"
                        strokeWidth={1.5 / transform.scale}
                        strokeDasharray={`${6 / transform.scale} ${4 / transform.scale}`}
                        pointerEvents="none"
                      />
                    ) : (
                      <line
                        key={`snap-${i}`}
                        x1={ln.value} y1={0} x2={ln.value} y2={canvasH}
                        stroke="rgba(99,210,255,0.7)"
                        strokeWidth={1.5 / transform.scale}
                        strokeDasharray={`${6 / transform.scale} ${4 / transform.scale}`}
                        pointerEvents="none"
                      />
                    )
                  ))}
                </svg>
                {displayGraph.nodes.map((n) => {
                  const id = sid(n.memorial_id)
                  const pos = effectivePositions[id]
                  if (!pos) return null
                  const { w: nw, h: nh } = genLayout.nodeSize

                  // Stub node: locked family member → render simplified locked card
                  if (n._stub) {
                    return (
                      <StubNodeCard
                        key={id}
                        memorial={n}
                        left={pos.x}
                        top={pos.y}
                        nodeW={nw}
                        nodeH={nh}
                        onUnlock={() => setVisibleFamilies(prev =>
                          prev.includes(n._family) ? prev : [...prev, n._family]
                        )}
                      />
                    )
                  }

                  return (
                    <GenTreeNodeCard
                      key={id}
                      memorial={n}
                      left={pos.x}
                      top={pos.y}
                      nodeW={nw}
                      nodeH={nh}
                      isRoot={n.memorial_id === displayGraph.root_id}
                      isBridge={bridgeNodeIds.has(id)}
                      clusterStyle={
                        genLayout.memorialClusterStyle?.[n.memorial_id] ??
                        genLayout.memorialClusterStyle?.[id]
                      }
                      relLabel={String(n.memorial_id) === String(sourceId) ? null : relLabels[id]}
                      isSelected={sid(n.memorial_id) === sid(sourceId)}
                      onClick={selectPerson}
                      editMode={editMode}
                      onNodeDragStart={handleNodeDragStart}
                      onPortDragStart={handlePortDragStart}
                    />
                  )
                })}
                {/* Drawing edge overlay */}
                {drawingEdge && effectivePositions[drawingEdge.fromId] && (
                  <svg
                    style={{ position: 'absolute', top: 0, left: 0, width: canvasW, height: canvasH, pointerEvents: 'none', overflow: 'visible' }}
                  >
                    <line
                      x1={effectivePositions[drawingEdge.fromId].cx}
                      y1={effectivePositions[drawingEdge.fromId].cy}
                      x2={drawingEdge.curX}
                      y2={drawingEdge.curY}
                      stroke="rgba(200,170,100,0.9)"
                      strokeWidth={2}
                      strokeDasharray="8 4"
                      strokeLinecap="round"
                    />
                    <circle cx={drawingEdge.curX} cy={drawingEdge.curY} r={5} fill="rgba(200,170,100,0.9)" />
                  </svg>
                )}
              </>
            ) : (
              <>
                <svg
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: canvasW,
                    height: canvasH,
                    pointerEvents: 'none',
                    overflow: 'visible',
                  }}
                >
                  {treeData.connectors.map(([x1, y1, x2, y2], i) => (
                    <line
                      key={i}
                      x1={x1 * HW}
                      y1={y1 * HH}
                      x2={x2 * HW}
                      y2={y2 * HH}
                      stroke="rgba(196,168,130,0.65)"
                      strokeWidth="1.5"
                    />
                  ))}
                </svg>
                {treeData.nodes.map((extNode) => {
                  const mid = Number(extNode.id)
                  const csty =
                    clusterTheme.memorialClusterStyle?.[mid] ??
                    clusterTheme.memorialClusterStyle?.[extNode.id]
                  return (
                    <NodeCard
                      key={extNode.id}
                      extNode={extNode}
                      nodeMap={nodeMap}
                      isRoot={extNode.id === sid(displayGraph.root_id)}
                      relLabel={String(extNode.id) === String(sourceId) ? null : relLabels[extNode.id]}
                      clusterStyle={csty}
                      isSelected={sid(mid) === sid(sourceId)}
                      onClick={selectPerson}
                    />
                  )
                })}
              </>
            )}
          </div>
        </div>

        {/* Fullscreen toggle — top-right corner, like video player */}
        <button
          type="button"
          className="ft-canvas-fullscreen"
          onClick={toggleTreeFullscreen}
          data-tooltip={treeFullscreen ? t('family.exit_fullscreen') : t('family.fullscreen')}
        >
          {treeFullscreen ? (
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/>
            </svg>
          ) : (
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>
            </svg>
          )}
        </button>

        {/* Bottom-left: Edit + Add relation (editor/owner only) */}
        {canEdit && (
          <div className="ft-canvas-actions">
            {layoutMode === 'generations' && (
              <button
                type="button"
                className={`ft-canvas-action-btn${editMode ? ' ft-canvas-action-btn--active' : ''}`}
                onClick={() => {
                  const next = !editMode
                  setEditMode(next)
                  setShowAddForm(false)
                  if (!next) {
                    // Snapshot ALL current positions so layout is fully frozen for this user
                    const snapshot = {}
                    const ep = effectivePositionsRef.current || {}
                    for (const [id, pos] of Object.entries(ep)) {
                      snapshot[id] = { x: pos.x, y: pos.y }
                    }
                    setNodeOverrides(snapshot)
                    saveLayout(snapshot)
                  }
                }}
                data-tooltip={editMode ? (t('family.edit_mode_exit') || 'Save and exit edit mode') : 'Drag cards to rearrange the tree'}
              >
                {editMode ? '✓' : '✎'}
                <span className="ft-canvas-action-label">
                  {editMode ? (t('family.edit_mode_exit') || 'Done') : (t('family.edit_mode') || 'Edit')}
                </span>
              </button>
            )}
            {!editMode && (
              <button
                type="button"
                className="ft-canvas-action-btn ft-canvas-action-btn--primary"
                onClick={() => { if (showAddForm) setShowAddForm(false); else { setSelectedId(null); beginLink() } }}
                data-tooltip={showAddForm ? t('common.cancel') : 'Add a family member to the tree'}
              >
                {showAddForm ? '✕' : '+'}
                <span className="ft-canvas-action-label">
                  {showAddForm ? t('common.cancel') : t('family.add_relation')}
                </span>
              </button>
            )}
          </div>
        )}

        {canEdit && editMode && <button type="button" className="ft-auto-layout btn" onClick={() => { setNodeOverrides({}); saveLayout({}) }}>{text('Упорядочить дерево', 'Arrange tree')}</button>}

        {/* Nav controls — bottom-right, always visible during zoom */}
        <div className="ft-canvas-nav">
          <button
            type="button"
            className="ft-canvas-nav-btn"
            onClick={fitWholeTree}
            data-tooltip={t('family.fit_whole_tree')}
          >
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 3h6v6H3z"/><path d="M15 3h6v6h-6z"/><path d="M3 15h6v6H3z"/><path d="M15 15h6v6h-6z"/>
            </svg>
          </button>
          <button
            type="button"
            className="ft-canvas-nav-btn"
            onClick={centerOnThisPerson}
            data-tooltip={t('family.center_on_person')}
          >
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>
            </svg>
          </button>
        </div>
        </div>
        <aside className="ft-person-panel" aria-label={text('Выбранный человек', 'Selected person')}>
          {(selectedNode?.avatar_photo_id || selectedNode?.cover_photo_id) ? <ApiMediaImage mediaId={selectedNode.avatar_photo_id || selectedNode.cover_photo_id} alt={sourceName} thumbnail={null} portrait={{ memorialId: sourceId, kind: 'avatar', version: JSON.stringify(selectedNode.portrait_settings || {}) }} className="ft-person-portrait" /> : <span className="ft-person-initials" aria-hidden="true">{getInitials(sourceName)}</span>}
          <h3>{memorialName(selectedNode) || sourceName}</h3><p className="form-hint">{selectedNode?.birth_year || ''}{selectedNode?.death_year ? ` — ${selectedNode.death_year}` : ''}</p>
          <button type="button" className="btn" onClick={focusSelectedPerson}>{text('Показать в дереве', 'Focus in tree')}</button>
          <button type="button" className="btn" onClick={() => navigate(`/memorials/${sourceId}?tab=media`)}>{text('Открыть мемориал', 'Open memorial')}</button>
          <h4>{text('Родственные связи', 'Relationships')}</h4>
          {selectedRelations.length ? [
            { title: text('Родители', 'Parents'), types: ['parent', 'adoptive_parent', 'step_parent'] },
            { title: text('Супруги и партнёры', 'Spouses and partners'), types: ['spouse', 'partner', 'ex_spouse'] },
            { title: text('Дети', 'Children'), types: ['child', 'adoptive_child', 'step_child'] },
            { title: text('Братья и сёстры', 'Siblings'), types: ['sibling', 'half_sibling'] },
            { title: text('Другие связи', 'Other relationships'), types: ['custom'] },
          ].map(group => { const members = selectedRelations.filter(r => group.types.includes(r.type)); return members.length ? <section className="ft-person-group" key={group.title}><h5>{group.title}</h5><ul>{members.map(({ node, type, label }) => <li key={`${node.memorial_id}:${type}`}><button type="button" onClick={() => selectPerson(node.memorial_id)}>{memorialName(node)}</button><span>{type === 'custom' && label ? label : relationName(type, node)} {text('для', 'of')} {sourceName}</span></li>)}</ul></section> : null }) : <p className="form-hint">{text('Связей пока нет.', 'No relationships yet.')}</p>}
          {sourceCanEdit ? <button type="button" className="btn btn-primary" onClick={beginLink}>{text('Добавить родственника', 'Add a relative')}</button> : <p className="form-hint">{text('Добавлять связи может владелец или редактор выбранной страницы.', 'The selected page owner or editor can add relationships.')}</p>}
          <p className="form-hint">{text('Подписи относятся к выбранному человеку, а не к посетителю.', 'Labels are relative to the selected person, not the visitor.')}</p>
        </aside></div>
      )}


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
