"""
API endpoints для работы с семейными связями и родословной.
"""
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy.orm import Session
from typing import List, Dict, Set, Optional, Tuple
from collections import defaultdict
from sqlalchemy import and_, or_, func
from app.models import Media, MediaType, RelativeCard
from app.api import relative_cards

from app.auth import get_current_user, get_optional_user, require_memorial_access
from app.db import get_db
from app.models import Memorial, FamilyRelationship, RelationshipType, User, UserRole, FamilyLinkRequest, FamilyLinkPrivacy
from app.services.family_graph import accessible_memorials, visible_relationships, validate_link, store_link, actual_owner
from sqlalchemy.exc import IntegrityError
from pydantic import BaseModel
from typing import Literal
from datetime import datetime, timezone
from app.schemas import (
    FamilyRelationshipCreate,
    FamilyRelationshipUpdate,
    FamilyRelationshipResponse,
    FamilyTreeResponse,
    FamilyTreeNode,
    ConnectionStep,
    HiddenConnection,
    HiddenConnectionsResponse,
    FullFamilyTreeResponse,
    FullTreeNode,
    FullTreeEdge,
    NetworkClustersResponse,
    NetworkCluster,
    NetworkClusterMember,
    NetworkBridge,
)

router = APIRouter(prefix="/family", tags=["family"])
router.include_router(relative_cards.router)


def _norm_rel_type(rel_type) -> str:
    return str(rel_type or "").lower()


def _neighbor_generation_for_full_tree(cur_gen: int, rel_type) -> int:
    """
    Поколение соседа при обходе из current по ребру memorial_id → related с типом rel_type.
    API: PARENT ⇒ related — родитель memorial; CHILD ⇒ related — ребёнок memorial.
    """
    t = _norm_rel_type(rel_type)
    if t in ("parent", "adoptive_parent", "step_parent"):
        return cur_gen - 1
    if t in ("child", "adoptive_child", "step_child"):
        return cur_gen + 1
    if t in ("spouse", "partner", "ex_spouse", "sibling", "half_sibling"):
        return cur_gen
    if t == "custom":
        return cur_gen
    return cur_gen


def _is_custom_rel(rel_type) -> bool:
    return _norm_rel_type(rel_type) == "custom"


def compute_full_tree_generations(
    adj: Dict[int, List[tuple]],
    root_id: int,
    max_depth: int,
) -> Dict[int, int]:
    """
    Поколения относительно корня (корень = 0; родители −1 за шаг вверх; дети +1 вниз).

    Сначала полностью насыщаем граф по всем связям, кроме custom (родство + супруги и т.д.),
    затем одна волна custom с тем же поколением, и снова — пока не перестанут появляться узлы.

    Так «мосты» custom не присваивают поколение раньше, чем зафиксировано родство parent/child,
    из‑за чего дети могли оказаться визуально «выше» родителей.
    """
    generation: Dict[int, int] = {root_id: 0}
    visited: Set[int] = {root_id}

    while True:
        changed = False
        while True:
            added = False
            for current in list(visited):
                cur_gen = generation[current]
                for neighbor_id, rel_type in adj.get(current, []):
                    if neighbor_id in visited:
                        continue
                    if _is_custom_rel(rel_type):
                        continue
                    neighbor_gen = _neighbor_generation_for_full_tree(cur_gen, rel_type)
                    if abs(neighbor_gen) > max_depth:
                        continue
                    generation[neighbor_id] = neighbor_gen
                    visited.add(neighbor_id)
                    added = True
                    changed = True
            if not added:
                break
        for current in list(visited):
            cur_gen = generation[current]
            for neighbor_id, rel_type in adj.get(current, []):
                if neighbor_id in visited:
                    continue
                if not _is_custom_rel(rel_type):
                    continue
                if abs(cur_gen) > max_depth:
                    continue
                generation[neighbor_id] = cur_gen
                visited.add(neighbor_id)
                changed = True
        if not changed:
            break

    return generation


def _build_parents_of_from_rels(all_rels, node_ids: Set[int]) -> Dict[int, List[int]]:
    """child_id → список родителей (по правилам API для PARENT/CHILD)."""
    parents_of: Dict[int, List[int]] = defaultdict(list)
    for rel in all_rels:
        if rel.memorial_id not in node_ids or rel.related_memorial_id not in node_ids:
            continue
        t = _norm_rel_type(rel.relationship_type.value)
        if t in ("parent", "adoptive_parent", "step_parent"):
            parents_of[rel.memorial_id].append(rel.related_memorial_id)
        elif t in ("child", "adoptive_child", "step_child"):
            parents_of[rel.related_memorial_id].append(rel.memorial_id)
    for k in list(parents_of.keys()):
        parents_of[k] = list(dict.fromkeys(parents_of[k]))
    return parents_of


def _build_same_generation_pairs_from_rels(all_rels, node_ids: Set[int]) -> List[Tuple[int, int]]:
    """Пары с одинаковым «этажом»: супруги, партнёры, братья/сёстры."""
    same_types = ("spouse", "partner", "ex_spouse", "sibling", "half_sibling")
    pairs: List[Tuple[int, int]] = []
    seen: Set[Tuple[int, int]] = set()
    for rel in all_rels:
        if rel.memorial_id not in node_ids or rel.related_memorial_id not in node_ids:
            continue
        if _norm_rel_type(rel.relationship_type.value) not in same_types:
            continue
        a, b = rel.memorial_id, rel.related_memorial_id
        key = (a, b) if a < b else (b, a)
        if key in seen:
            continue
        seen.add(key)
        pairs.append((a, b))
    return pairs


def _dedupe_undirected_pairs(pairs: List[Tuple[int, int]]) -> List[Tuple[int, int]]:
    seen: Set[Tuple[int, int]] = set()
    out: List[Tuple[int, int]] = []
    for a, b in pairs:
        key = (a, b) if a < b else (b, a)
        if key in seen:
            continue
        seen.add(key)
        out.append((a, b))
    return out


def _infer_sibling_pairs_from_shared_parents(parents_of: Dict[int, List[int]]) -> List[Tuple[int, int]]:
    """Все пары детей с общим родителем — один этаж (брат/сестра в full-tree)."""
    by_parent: Dict[int, List[int]] = defaultdict(list)
    for child, plist in parents_of.items():
        for p in plist:
            by_parent[p].append(child)
    pairs: List[Tuple[int, int]] = []
    seen: Set[Tuple[int, int]] = set()
    for kids in by_parent.values():
        uniq = sorted(set(kids))
        for i in range(len(uniq)):
            for j in range(i + 1, len(uniq)):
                a, b = uniq[i], uniq[j]
                key = (a, b) if a < b else (b, a)
                if key in seen:
                    continue
                seen.add(key)
                pairs.append((a, b))
    return pairs


def refine_generations_parent_child(
    generation: Dict[int, int],
    parents_of: Dict[int, List[int]],
    same_gen_pairs: List[Tuple[int, int]],
    focal_id: int,
) -> None:
    """
    Согласовать поколения: у всех родителей одного ребёнка один gen; ребёнок = родитель + 1;
    супруги/братья — один gen. После каждой итерации корень сдвигается к 0.
    Устраняет инверсии «дети выше родителей» при сложных графах.
    """
    if focal_id not in generation:
        return
    for _ in range(max(200, len(generation) * 10)):
        changed = False
        for a, b in same_gen_pairs:
            if a not in generation or b not in generation:
                continue
            g = min(generation[a], generation[b])
            if generation[a] != g or generation[b] != g:
                generation[a] = generation[b] = g
                changed = True
        for child, plist in parents_of.items():
            if child not in generation or not plist:
                continue
            known = [p for p in plist if p in generation]
            if not known:
                continue
            pg = min(generation[p] for p in known)
            for p in known:
                if generation[p] != pg:
                    generation[p] = pg
                    changed = True
            exp = pg + 1
            if generation[child] != exp:
                generation[child] = exp
                changed = True
        for child, plist in parents_of.items():
            if child not in generation:
                continue
            cg = generation[child]
            for p in plist:
                if p not in generation:
                    generation[p] = cg - 1
                    changed = True
                elif generation[p] != cg - 1:
                    generation[p] = cg - 1
                    changed = True
        d = -generation[focal_id]
        if d != 0:
            for k in generation:
                generation[k] += d
            changed = True
        if not changed:
            break


@router.get("/search")
def search_memorials(q: str = Query("", max_length=120), mine: bool = False, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    from app.api.kin import filter_names, directory_query
    # This legacy picker needs full details. Never return a search-only card here.
    query = directory_query(db, current_user.id).filter(
        or_(Memorial.owner_id == current_user.id, Memorial.is_public.is_(True)))
    if mine:
        query = query.filter(Memorial.owner_id == current_user.id)
    query = filter_names(db, query, q).with_entities(Memorial)
    return [dict(id=m.id, owned=m.owner_id == current_user.id, name=m.name, gender=m.gender, maiden_name=m.maiden_name, birth_date=m.birth_date, death_date=m.death_date,
                 cover_photo_id=m.cover_photo_id, is_public=m.is_public)
            for m in query.order_by(Memorial.name, Memorial.id).limit(30).all()]


def _commit(db):
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "The relationship was already saved. Refresh the tree.")


def _request_response(req, db, user):
    source = db.get(Memorial, req.memorial_id)
    target = db.get(Memorial, req.related_memorial_id)
    # The exact pair is disclosed only to the sender and the explicitly invited
    # target owner, never as a graph traversal or a general private-page search.
    return dict(id=req.id, memorial_id=req.memorial_id, related_memorial_id=req.related_memorial_id,
                memorial_name=source.name if source else None, related_memorial_name=target.name if target else None,
                relationship_type=req.relationship_type.value, custom_label=req.custom_label,
                status=req.status, is_public=req.is_public, message=req.notes,
                can_respond=bool(target and actual_owner(target, user) and target.owner_id == req.target_owner_id
                                 and source and source.owner_id == req.source_owner_id and req.status == "pending"),
                created_at=req.created_at)


@router.get("/requests")
def list_link_requests(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    owned = db.query(Memorial.id).filter(Memorial.owner_id == current_user.id)
    requests = db.query(FamilyLinkRequest).filter(or_(FamilyLinkRequest.requester_id == current_user.id,
                                                     FamilyLinkRequest.related_memorial_id.in_(owned))).order_by(FamilyLinkRequest.created_at.desc()).limit(100).all()
    return [_request_response(r, db, current_user) for r in requests]


class LinkDecision(BaseModel):
    decision: Literal["accept", "reject"]


@router.post("/requests/{request_id}/respond")
def respond_link_request(request_id: int, data: LinkDecision, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    req = db.query(FamilyLinkRequest).filter_by(id=request_id).with_for_update().first()
    if not req:
        raise HTTPException(404, "Request not found")
    pages = {m.id: m for m in db.query(Memorial).filter(Memorial.id.in_([req.memorial_id, req.related_memorial_id])).order_by(Memorial.id).with_for_update().all()}
    target = pages.get(req.related_memorial_id)
    source = pages.get(req.memorial_id)
    if not target or not actual_owner(target, current_user):
        raise HTTPException(403, "Only the memorial owner can review this request")
    if req.status != "pending":
        raise HTTPException(409, "Request already reviewed")
    if not source or source.owner_id != req.source_owner_id or target.owner_id != req.target_owner_id:
        raise HTTPException(409, "Ownership changed. Please send a new request.")
    if data.decision == "accept":
        validate_link(db, req.memorial_id, req.related_memorial_id, req.relationship_type, req.custom_label)
        from types import SimpleNamespace
        # The family message is private, never copy it to the relationship.
        store_link(db, req.memorial_id, req.related_memorial_id, SimpleNamespace(
            relationship_type=req.relationship_type, custom_label=req.custom_label, notes=None,
            nickname_for_visitor=req.nickname_for_visitor, is_public=req.is_public))
    from app.api.hub import emit
    emit(db,req.source_owner_id,req.memorial_id,"family","Родство подтверждено" if data.decision=="accept" else "Родство не подтверждено")
    req.status = "accepted" if data.decision == "accept" else "rejected"
    req.reviewed_by = current_user.id
    req.reviewed_at = datetime.now(timezone.utc)
    _commit(db)
    return _request_response(req, db, current_user)


@router.delete("/requests/{request_id}", status_code=204)
def cancel_link_request(request_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    req = db.query(FamilyLinkRequest).filter_by(id=request_id).with_for_update().first()
    if not req:
        raise HTTPException(404, "Request not found")
    if req.requester_id != current_user.id:
        raise HTTPException(403, "Only the sender can cancel this request")
    if req.status != "pending":
        raise HTTPException(409, "Request already reviewed")
    req.status = "cancelled"
    _commit(db)


@router.post("/memorials/{memorial_id}/relationships", status_code=201)
async def create_relationship(memorial_id: int, relationship: FamilyRelationshipCreate,
                              current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    memorial = require_memorial_access(memorial_id, current_user, db, min_role=UserRole.EDITOR)
    related = require_memorial_access(relationship.related_memorial_id, current_user, db, allow_public=True)
    validate_link(db, memorial_id, related.id, relationship.relationship_type, relationship.custom_label)
    # Publishing a relation needs actual owner consent, even in investor mode.
    if relationship.is_public and not actual_owner(memorial, current_user):
        raise HTTPException(403, "Only the owner can publish a family relationship")
    if memorial.owner_id != related.owner_id and not (actual_owner(memorial, current_user) and actual_owner(related, current_user)):
        if not actual_owner(memorial, current_user):
            raise HTTPException(403, "Ask the owner of this page to send a family link request")
        from app.api.kin import Proposal, blocked, Privacy
        prefs = db.get(Privacy, related.id)
        if prefs and not prefs.allow_family:
            raise HTTPException(403, "Владелец отключил запросы родства")
        if (related.id,) in blocked(db, current_user.id).all():
            raise HTTPException(404, "Page unavailable")
        low, high = sorted((memorial_id, related.id))
        if db.query(Proposal).filter_by(pending=f"pair:{low}:{high}").first():
            raise HTTPException(409, "A request for this pair is already pending")
        pending = db.query(FamilyLinkRequest).filter(FamilyLinkRequest.status == "pending", or_(
            and_(FamilyLinkRequest.memorial_id == memorial_id, FamilyLinkRequest.related_memorial_id == related.id),
            and_(FamilyLinkRequest.memorial_id == related.id, FamilyLinkRequest.related_memorial_id == memorial_id)
        )).first()
        if pending:
            raise HTTPException(409, "A request for this pair is already pending")
        if not (relationship.notes or "").strip() or len(relationship.notes) > 500:
            raise HTTPException(422, "Расскажите семье, как вы связаны (до 500 символов)")
        req = FamilyLinkRequest(memorial_id=memorial_id, related_memorial_id=related.id,
                                requester_id=current_user.id, source_owner_id=memorial.owner_id,
                                target_owner_id=related.owner_id, **relationship.model_dump(exclude={"related_memorial_id"}))
        db.add(req)
        _commit(db)
        db.refresh(req)
        return dict(status="pending", request_id=req.id)
    require_memorial_access(related.id, current_user, db, min_role=UserRole.EDITOR)
    rel = store_link(db, memorial_id, related.id, relationship)
    _commit(db)
    db.refresh(rel)
    response = FamilyRelationshipResponse.model_validate(rel)
    response.related_memorial_name = related.name
    return response


@router.get("/memorials/{memorial_id}/relationships", response_model=List[FamilyRelationshipResponse])
async def get_relationships(
    memorial_id: int,
    relationship_type: Optional[RelationshipType] = None,
    current_user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """
    Получить все семейные связи мемориала.

    Query параметры:
    - relationship_type: фильтр по типу связи (parent, child, spouse, sibling)
    """
    memorial = require_memorial_access(memorial_id, current_user, db, min_role=UserRole.VIEWER, allow_public=True)
    if not memorial:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Memorial not found"
        )
    
    query = db.query(FamilyRelationship).filter(
        FamilyRelationship.memorial_id == memorial_id
    )
    
    if relationship_type:
        query = query.filter(FamilyRelationship.relationship_type == relationship_type)
    
    relationships = [r for r in visible_relationships(db, current_user) if r.memorial_id == memorial_id
                     and (not relationship_type or r.relationship_type == relationship_type)]

    # Bulk-load связанных мемориалов — один запрос вместо N
    related_ids = {rel.related_memorial_id for rel in relationships}
    memorials_by_id = {}
    if related_ids:
        memorials_by_id = {
            m.id: m
            for m in db.query(Memorial).filter(Memorial.id.in_(related_ids)).all()
        }

    return [
        FamilyRelationshipResponse(
            id=rel.id,
            memorial_id=rel.memorial_id,
            related_memorial_id=rel.related_memorial_id,
            relationship_type=rel.relationship_type,
            custom_label=rel.custom_label,
            notes=rel.notes,
            related_memorial_name=memorials_by_id.get(rel.related_memorial_id, Memorial()).name,
            created_at=rel.created_at,
        )
        for rel in relationships
    ]


@router.delete("/relationships/{relationship_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_relationship(
    relationship_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Удалить семейную связь.
    Автоматически удаляет обратную связь, если она была создана автоматически.
    """
    relationship = db.query(FamilyRelationship).filter(FamilyRelationship.id == relationship_id).first()
    if not relationship:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Relationship not found"
        )

    # Проверяем EDITOR доступ к мемориалу связи
    require_memorial_access(relationship.memorial_id, current_user, db, min_role=UserRole.EDITOR)
    
    # Удаление обратной связи
    DELETE_REVERSE_MAP = {
        RelationshipType.PARENT:          RelationshipType.CHILD,
        RelationshipType.CHILD:           RelationshipType.PARENT,
        RelationshipType.STEP_PARENT:     RelationshipType.STEP_CHILD,
        RelationshipType.STEP_CHILD:      RelationshipType.STEP_PARENT,
        RelationshipType.ADOPTIVE_PARENT: RelationshipType.ADOPTIVE_CHILD,
        RelationshipType.ADOPTIVE_CHILD:  RelationshipType.ADOPTIVE_PARENT,
        RelationshipType.SPOUSE:          RelationshipType.SPOUSE,
        RelationshipType.EX_SPOUSE:       RelationshipType.EX_SPOUSE,
        RelationshipType.PARTNER:         RelationshipType.PARTNER,
        RelationshipType.SIBLING:         RelationshipType.SIBLING,
        RelationshipType.HALF_SIBLING:    RelationshipType.HALF_SIBLING,
    }
    reverse_type = DELETE_REVERSE_MAP.get(relationship.relationship_type)
    
    if reverse_type:
        reverse = db.query(FamilyRelationship).filter(
            FamilyRelationship.memorial_id == relationship.related_memorial_id,
            FamilyRelationship.related_memorial_id == relationship.memorial_id,
            FamilyRelationship.relationship_type == reverse_type
        ).first()
        if reverse:
            db.delete(reverse)
    
    from app.api.kin import Proposal
    low, high = sorted((relationship.memorial_id, relationship.related_memorial_id))
    db.query(Proposal).filter(Proposal.linked.is_(True), Proposal.source.in_([low, high]),
        Proposal.target.in_([low, high])).update({"linked":False})
    db.delete(relationship)
    db.flush()
    remaining = db.query(FamilyRelationship).filter(or_(
        and_(FamilyRelationship.memorial_id == low, FamilyRelationship.related_memorial_id == high),
        and_(FamilyRelationship.memorial_id == high, FamilyRelationship.related_memorial_id == low),
    )).first()
    if not remaining:
        db.query(FamilyLinkPrivacy).filter_by(memorial_low=low, memorial_high=high).delete()
    db.commit()

    return None


@router.patch("/relationships/{relationship_id}", response_model=FamilyRelationshipResponse)
async def update_relationship(
    relationship_id: int,
    data: FamilyRelationshipUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Обновить семейную связь (nickname_for_visitor, notes, custom_label)."""
    relationship = db.query(FamilyRelationship).filter(FamilyRelationship.id == relationship_id).first()
    if not relationship:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Relationship not found")

    require_memorial_access(relationship.memorial_id, current_user, db, min_role=UserRole.EDITOR)

    updates = data.model_dump(exclude_unset=True)
    if "relationship_type" in updates and updates["relationship_type"] != relationship.relationship_type:
        raise HTTPException(400, "Remove and recreate the relationship to change its type")
    if relationship.relationship_type == RelationshipType.CUSTOM and "custom_label" in updates and not (updates["custom_label"] or "").strip():
        raise HTTPException(400, "custom_label is required")
    for field, value in updates.items():
        setattr(relationship, field, value)

    db.commit()
    db.refresh(relationship)

    related = db.query(Memorial).filter(Memorial.id == relationship.related_memorial_id).first()
    response = FamilyRelationshipResponse.model_validate(relationship)
    response.related_memorial_name = related.name if related else None
    return response


@router.get("/memorials/{memorial_id}/tree", response_model=FamilyTreeResponse)
async def get_family_tree(
    memorial_id: int,
    max_depth: int = Query(3, ge=1, le=10),
    current_user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """
    Получить семейное дерево мемориала.

    Query параметры:
    - max_depth: максимальная глубина дерева (по умолчанию 3)
    """
    memorial = require_memorial_access(memorial_id, current_user, db, min_role=UserRole.VIEWER, allow_public=True)
    if not memorial:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Memorial not found"
        )
    
    # --- Bulk-load all data for the tree (3 DB queries total) ---
    # BFS to discover all node IDs within max_depth
    all_ids: Set[int] = {memorial_id}
    frontier: Set[int] = {memorial_id}
    depth_map: Dict[int, int] = {memorial_id: 0}

    visible_rels = visible_relationships(db, current_user, memorial_id)
    while frontier:
        rels_batch = [r for r in visible_rels if r.memorial_id in frontier]
        new_ids: Set[int] = set()
        for rel in rels_batch:
            if rel.related_memorial_id not in all_ids:
                new_depth = depth_map[rel.memorial_id] + 1
                if new_depth <= max_depth:
                    new_ids.add(rel.related_memorial_id)
                    depth_map[rel.related_memorial_id] = new_depth
        all_ids.update(new_ids)
        frontier = new_ids

    memorials_map: Dict[int, Memorial] = {
        m.id: m for m in db.query(Memorial).filter(Memorial.id.in_(all_ids)).all()
    }
    all_rels = [r for r in visible_rels if r.memorial_id in all_ids and r.related_memorial_id in all_ids]

    children_map: Dict[int, List[int]] = defaultdict(list)
    spouse_map: Dict[int, List[int]] = defaultdict(list)
    for rel in all_rels:
        if rel.relationship_type == RelationshipType.CHILD:
            # memorial_id is parent, related_memorial_id is child
            children_map[rel.memorial_id].append(rel.related_memorial_id)
        elif rel.relationship_type == RelationshipType.PARENT:
            # memorial_id is child, related_memorial_id is parent → parent has memorial as child
            children_map[rel.related_memorial_id].append(rel.memorial_id)
        elif rel.relationship_type == RelationshipType.SPOUSE:
            spouse_map[rel.memorial_id].append(rel.related_memorial_id)

    def build_tree(node_id: int, depth: int, visited: Set[int]) -> Optional[FamilyTreeNode]:
        if depth > max_depth or node_id in visited:
            return None
        visited = visited | {node_id}

        m = memorials_map.get(node_id)
        if not m:
            return None

        children = []
        for child_id in children_map.get(node_id, []):
            child_node = build_tree(child_id, depth + 1, visited)
            if child_node:
                children.append(child_node)

        spouses = []
        for spouse_id in spouse_map.get(node_id, []):
            sm = memorials_map.get(spouse_id)
            if sm:
                spouses.append(FamilyTreeNode(
                    memorial_id=sm.id,
                    name=sm.name,
                    birth_date=sm.birth_date,
                    death_date=sm.death_date,
                    relationship_type=RelationshipType.SPOUSE,
                    cover_photo_id=sm.cover_photo_id,
                    avatar_photo_id=((sm.portrait_settings or {}).get("avatar") or {}).get("media_id") or sm.cover_photo_id,
                    portrait_settings=sm.portrait_settings,
                    children=[],
                    spouses=[]
                ))

        return FamilyTreeNode(
            memorial_id=m.id,
            name=m.name,
            birth_date=m.birth_date,
            death_date=m.death_date,
            cover_photo_id=m.cover_photo_id,
            avatar_photo_id=((m.portrait_settings or {}).get("avatar") or {}).get("media_id") or m.cover_photo_id,
            portrait_settings=m.portrait_settings,
            children=children,
            spouses=spouses
        )

    def count_nodes(node: FamilyTreeNode) -> int:
        count = 1
        for child in node.children:
            count += count_nodes(child)
        for spouse in node.spouses:
            count += 1
        return count

    root = build_tree(memorial_id, 0, set())
    if not root:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to build family tree"
        )
    
    total_nodes = count_nodes(root)

    return FamilyTreeResponse(
        root=root,
        total_nodes=total_nodes
    )


@router.get("/memorials/{memorial_id}/full-tree", response_model=FullFamilyTreeResponse)
async def get_full_family_tree(
    memorial_id: int,
    branch: bool = False,
    cards: bool = False,
    target: Optional[int] = None,
    max_depth: int = Query(6, ge=1, le=10),
    current_user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """
    Полный граф семьи: предки (generation < 0), потомки (generation > 0),
    выбранный человек (generation = 0). BFS по всему графу связей.
    """
    if memorial_id < 0 and cards and branch:
        relative_cards.own_card(db, current_user, -memorial_id)
    else:
        require_memorial_access(memorial_id, current_user, db, min_role=UserRole.VIEWER, allow_public=True)

    # In branch mode count hops (including spouses). Read one extra frontier
    # for expansion hints, applying the same ACL before every traversal.
    included = {memorial_id}
    if target is not None and cards and branch and current_user:
        prev, all_rels = relative_cards.index(db, current_user, memorial_id)
        if target not in prev:
            raise HTTPException(404)
        while target is not None:
            included.add(target)
            target = prev[target]
        max_depth = len(included)
    elif branch:
        frontier = included.copy()
        collected = {}
        for step in range(max_depth + 1):
            if not frontier:
                break
            rows = visible_relationships(db, current_user, origins=frontier)
            if cards:
                rows += relative_cards.card_edges(db, current_user, frontier)
            collected.update((r.id, r) for r in rows)
            if step < max_depth:
                frontier = {i for r in rows for i in (r.memorial_id, r.related_memorial_id)} - included
                included.update(frontier)
        all_rels = list(collected.values())
    else:
        all_rels = visible_relationships(db, current_user, memorial_id)

    # Build undirected adjacency: node_id → [(neighbor_id, rel_type)]
    adj: Dict[int, List[tuple]] = defaultdict(list)
    for rel in all_rels:
        adj[rel.memorial_id].append((rel.related_memorial_id, rel.relationship_type.value))

    neighbors = {mid: {n for n, _ in rows} for mid, rows in adj.items()}
    if branch:
        adj = {mid: [(n, t) for n, t in rows if n in included] for mid, rows in adj.items() if mid in included}
    generation = compute_full_tree_generations(adj, memorial_id, max_depth)
    node_ids = set(generation.keys())
    parents_of = _build_parents_of_from_rels(all_rels, node_ids)
    same_pairs = _dedupe_undirected_pairs(
        _build_same_generation_pairs_from_rels(all_rels, node_ids)
        + _infer_sibling_pairs_from_shared_parents(parents_of)
    )
    refine_generations_parent_child(generation, parents_of, same_pairs, memorial_id)

    # Bulk-load memorials
    memorials_map: Dict[int, Memorial] = {
        m.id: m for m in db.query(Memorial).filter(Memorial.id.in_(node_ids)).all()
    }

    photos = dict(db.query(Media.memorial_id, func.min(Media.id)).filter(
        Media.memorial_id.in_(node_ids), Media.media_type == MediaType.PHOTO
    ).group_by(Media.memorial_id).all())
    nodes = []
    if cards and current_user:
        for card in db.query(RelativeCard).filter(RelativeCard.owner_id == current_user.id,
                RelativeCard.id.in_([-i for i in node_ids if i < 0])):
            links = neighbors.get(-card.id, set())
            nodes.append(relative_cards.card_node(card, generation[-card.id],
                         has_more=bool(links - node_ids), neighbor_count=len(links)))
    for mid in node_ids:
        m = memorials_map.get(mid)
        if not m:
            continue
        nodes.append(FullTreeNode(
            memorial_id=m.id,
            name=m.name,
            birth_year=m.birth_date.year if m.birth_date else None,
            death_year=m.death_date.year if m.death_date else None,
            cover_photo_id=m.cover_photo_id,
            avatar_photo_id=((m.portrait_settings or {}).get("avatar") or {}).get("media_id") or m.cover_photo_id or photos.get(mid),
            can_add_card=bool(current_user and current_user.id == m.owner_id),
            has_more=bool(neighbors.get(mid, set()) - node_ids),
            neighbor_count=len(neighbors.get(mid, set())),
            portrait_settings=m.portrait_settings,
            voice_gender=m.voice_gender,
            gender=m.gender,
            maiden_name=m.maiden_name,
            generation=generation[mid],
        ))

    # Build edges (only between nodes in the graph, deduplicate)
    seen_edges: Set[tuple] = set()
    edges = []
    for rel in all_rels:
        if rel.memorial_id in node_ids and rel.related_memorial_id in node_ids:
            key = (min(rel.memorial_id, rel.related_memorial_id),
                   max(rel.memorial_id, rel.related_memorial_id),
                   rel.relationship_type.value)
            if key not in seen_edges:
                seen_edges.add(key)
                edges.append(FullTreeEdge(
                    source=rel.memorial_id,
                    target=rel.related_memorial_id,
                    type=rel.relationship_type.value,
                    label=rel.custom_label if rel.relationship_type.value == 'custom' else None,
                ))

    from app.api.kin import add_private_leaves
    add_private_leaves(db, current_user, nodes, edges)
    return FullFamilyTreeResponse(nodes=nodes, edges=edges, root_id=memorial_id)


REL_LABELS = {
    "parent": "родитель",
    "child": "ребёнок",
    "spouse": "супруг/супруга",
    "sibling": "брат/сестра",
}

REL_LABELS_REVERSE = {
    "parent": "ребёнок",
    "child": "родитель",
    "spouse": "супруг/супруга",
    "sibling": "брат/сестра",
}


@router.get("/memorials/{memorial_id}/hidden-connections", response_model=HiddenConnectionsResponse)
async def get_hidden_connections(
    memorial_id: int,
    max_depth: int = Query(6, ge=2, le=10),
    current_user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """
    Найти все родственные связи (прямые и скрытые) через BFS по всему графу.

    Возвращает:
    - direct: прямые связи (1 хоп)
    - hidden: неочевидные связи (2+ хопов) — например, троюродные через смену фамилии
    """
    memorial = require_memorial_access(memorial_id, current_user, db, min_role=UserRole.VIEWER, allow_public=True)
    if not memorial:
        raise HTTPException(status_code=404, detail="Memorial not found")

    # Загружаем все связи одним запросом (нужны оба направления)
    all_rels = visible_relationships(db, current_user, memorial_id)

    # Строим неориентированный граф: node_id → [(neighbor_id, rel_type, direction)]
    graph: Dict[int, List[tuple]] = defaultdict(list)
    for rel in all_rels:
        graph[rel.memorial_id].append((rel.related_memorial_id, rel.relationship_type.value, "forward"))
        graph[rel.related_memorial_id].append((rel.memorial_id, rel.relationship_type.value, "reverse"))

    # BFS: для каждого узла храним путь ConnectionStep[]
    visited: Dict[int, List[ConnectionStep]] = {memorial_id: []}
    queue: List[int] = [memorial_id]
    all_names: Dict[int, str] = {memorial.id: memorial.name}

    while queue:
        current = queue.pop(0)
        current_path = visited[current]
        if len(current_path) >= max_depth:
            continue
        for neighbor_id, rel_type, direction in graph[current]:
            if neighbor_id in visited:
                continue
            label = REL_LABELS.get(rel_type, rel_type) if direction == "forward" else REL_LABELS_REVERSE.get(rel_type, rel_type)
            if neighbor_id not in all_names:
                m = db.query(Memorial.id, Memorial.name).filter(Memorial.id == neighbor_id).first()
                all_names[neighbor_id] = m.name if m else f"Мемориал #{neighbor_id}"
            step = ConnectionStep(
                memorial_id=current,
                name=all_names[current],
                relationship_label=label,
            )
            visited[neighbor_id] = current_path + [step]
            queue.append(neighbor_id)

    def _make_summary(path: List[ConnectionStep], target_name: str) -> str:
        if not path:
            return "прямая связь"
        parts = " → ".join(f"{s.name} ({s.relationship_label})" for s in path)
        return f"{parts} → {target_name}"

    direct: List[HiddenConnection] = []
    hidden: List[HiddenConnection] = []

    for node_id, path in visited.items():
        if node_id == memorial_id:
            continue
        hops = len(path)
        target_name = all_names.get(node_id, f"Мемориал #{node_id}")
        conn = HiddenConnection(
            target_memorial_id=node_id,
            target_name=target_name,
            path=path,
            hops=hops,
            connection_summary=_make_summary(path, target_name),
        )
        if hops == 1:
            direct.append(conn)
        else:
            hidden.append(conn)

    hidden.sort(key=lambda c: c.hops)
    return HiddenConnectionsResponse(hidden=hidden, direct=direct)


# Cluster island colors (cycling palette)
_CLUSTER_COLORS = [
    "#4A7C59",  # forest green  — Kelly
    "#5B7FA6",  # slate blue    — Anderson
    "#C0622E",  # terracotta    — Chang
    "#8E6BAB",  # purple        — Rossi
    "#B8963E",  # gold          — cluster 5
    "#3D8B8B",  # teal          — cluster 6
    "#A05070",  # mauve         — cluster 7
    "#607060",  # sage          — cluster 8
]

STRUCTURAL_TYPES = {"parent", "child", "spouse", "sibling",
                    "PARENT", "CHILD", "SPOUSE", "SIBLING"}


@router.get("/memorials/{memorial_id}/network-clusters", response_model=NetworkClustersResponse)
async def get_network_clusters(
    memorial_id: int,
    current_user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """
    Return family clusters (connected components via structural edges) and cross-cluster
    bridges (custom-type edges).  Used by the Family Network visualisation.
    """
    memorial = require_memorial_access(memorial_id, current_user, db, min_role=UserRole.VIEWER, allow_public=True)
    if not memorial:
        raise HTTPException(status_code=404, detail="Memorial not found")

    all_rels = visible_relationships(db, current_user, memorial_id)

    # Split into structural and custom edges
    structural: List[tuple] = []   # (a, b)
    custom_edges: List[FamilyRelationship] = []
    for rel in all_rels:
        if rel.relationship_type.value in STRUCTURAL_TYPES:
            structural.append((rel.memorial_id, rel.related_memorial_id))
        else:
            custom_edges.append(rel)

    # Collect all memorial IDs touched by any relationship
    all_ids: Set[int] = set()
    for a, b in structural:
        all_ids.add(a)
        all_ids.add(b)
    for rel in custom_edges:
        all_ids.add(rel.memorial_id)
        all_ids.add(rel.related_memorial_id)
    # Also include the focal memorial
    all_ids.add(memorial_id)

    # Build undirected adjacency for structural edges only
    struct_adj: Dict[int, Set[int]] = defaultdict(set)
    for a, b in structural:
        struct_adj[a].add(b)
        struct_adj[b].add(a)

    # Find connected components (clusters) via BFS
    component: Dict[int, int] = {}   # memorial_id → cluster_id
    cluster_idx = 0
    for start in sorted(all_ids):
        if start in component:
            continue
        queue = [start]
        component[start] = cluster_idx
        while queue:
            cur = queue.pop(0)
            for nb in struct_adj.get(cur, []):
                if nb not in component:
                    component[nb] = cluster_idx
                    queue.append(nb)
        cluster_idx += 1

    focal_cluster_id = component.get(memorial_id, 0)

    # Bulk-load all memorials in all_ids
    memorials_map: Dict[int, Memorial] = {
        m.id: m for m in db.query(Memorial).filter(Memorial.id.in_(all_ids)).all()
    }

    # Build cluster objects
    cluster_members: Dict[int, List[NetworkClusterMember]] = defaultdict(list)
    for mid, cid in sorted(component.items()):
        m = memorials_map.get(mid)
        if not m:
            continue
        cluster_members[cid].append(NetworkClusterMember(
            memorial_id=m.id,
            name=m.name,
            birth_year=m.birth_date.year if m.birth_date else None,
            death_year=m.death_date.year if m.death_date else None,
            cover_photo_id=m.cover_photo_id,
            avatar_photo_id=((m.portrait_settings or {}).get("avatar") or {}).get("media_id") or m.cover_photo_id,
            portrait_settings=m.portrait_settings,
            is_alive=m.death_date is None,
        ))

    def _cluster_label(cid: int) -> str:
        members = cluster_members.get(cid, [])
        # derive label from last alphabetic word of each name (surname heuristic)
        import re
        surnames = []
        seen = set()
        for mem in members:
            # strip parenthetical maiden names like "(урожд. Попова)"
            clean = re.sub(r'\(.*?\)', '', mem.name).strip()
            words = [w for w in clean.split() if w.isalpha()]
            if words:
                sn = words[-1]
                if sn not in seen:
                    seen.add(sn)
                    surnames.append(sn)
        return " · ".join(surnames[:3]) or f"Cluster {cid + 1}"

    clusters = [
        NetworkCluster(
            cluster_id=cid,
            label=_cluster_label(cid),
            members=cluster_members[cid],
            color=_CLUSTER_COLORS[cid % len(_CLUSTER_COLORS)],
        )
        for cid in sorted(cluster_members.keys())
    ]

    # Build bridges (custom edges that cross cluster boundaries, deduplicated)
    seen_bridges: Set[tuple] = set()
    bridges: List[NetworkBridge] = []
    for rel in custom_edges:
        cid_a = component.get(rel.memorial_id)
        cid_b = component.get(rel.related_memorial_id)
        if cid_a is None or cid_b is None or cid_a == cid_b:
            continue
        key = (min(cid_a, cid_b), max(cid_a, cid_b),
               min(rel.memorial_id, rel.related_memorial_id),
               max(rel.memorial_id, rel.related_memorial_id))
        if key in seen_bridges:
            continue
        seen_bridges.add(key)
        src = memorials_map.get(rel.memorial_id)
        tgt = memorials_map.get(rel.related_memorial_id)
        bridges.append(NetworkBridge(
            source_cluster_id=cid_a,
            target_cluster_id=cid_b,
            source_memorial_id=rel.memorial_id,
            target_memorial_id=rel.related_memorial_id,
            source_name=src.name if src else f"#{rel.memorial_id}",
            target_name=tgt.name if tgt else f"#{rel.related_memorial_id}",
            label=rel.custom_label or "connection",
        ))

    return NetworkClustersResponse(
        clusters=clusters,
        bridges=bridges,
        focal_cluster_id=focal_cluster_id,
    )
