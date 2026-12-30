"""Private cards and a permission-filtered index of reachable people."""
from collections import defaultdict, deque
from datetime import date, datetime
from types import SimpleNamespace
from typing import Optional, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import or_

from app.auth import get_current_user, require_memorial_access
from app.db import get_db
from app.models import (RelativeCard, CardLink, Memorial, MemorialAccess,
                        User, UserRole, RelationshipType)
from app.schemas import FullTreeNode, FamilyRelationshipCreate
from app.services.billing import check_memorial_limit
from app.i18n import get_lang
from app.services.family_graph import visible_relationships, store_link, validate_link, REVERSE

router = APIRouter()


class CardFields(BaseModel):
    name: Optional[str] = Field(None, max_length=255)
    gender: Optional[Literal["male", "female"]] = None
    birth_date: Optional[date] = None
    death_date: Optional[date] = None
    is_living: bool = False
    consent: bool = False


class NewCard(CardFields):
    name: str = Field(min_length=1, max_length=255)
    relationship_type: RelationshipType
    custom_label: Optional[str] = Field(None, max_length=100)


def own_card(db, user, cid, lock=False):
    if not user:
        raise HTTPException(404)
    query = db.query(RelativeCard).filter_by(owner_id=user.id, id=cid)
    card = (query.with_for_update() if lock else query).first()
    if not card:
        raise HTTPException(404)
    return card


def fill(card, data):
    if "name" in data.model_fields_set:
        card.name = (data.name or "").strip()
    if not card.name:
        raise HTTPException(422, "Укажите имя")
    for field in ("birth_date", "death_date"):
        if field in data.model_fields_set:
            value = getattr(data, field)
            setattr(card, field, datetime.combine(value, datetime.min.time()) if value else None)
    if "gender" in data.model_fields_set:
        card.gender = data.gender
    if "is_living" in data.model_fields_set:
        if data.is_living and not card.is_living and not data.consent:
            raise HTTPException(422, "Нужно согласие на добавление в дерево")
        card.is_living = data.is_living
    if card.is_living and card.death_date or (card.death_date and card.birth_date and card.death_date < card.birth_date):
        raise HTTPException(422, "Проверьте даты")


def card_node(c, generation=0, **extra):
    return FullTreeNode(memorial_id=-c.id, name=c.name, gender=c.gender, generation=generation,
                        is_card=True, can_add_card=True, is_living=c.is_living, can_convert=not c.is_living,
                        birth_date=c.birth_date.date() if c.birth_date else None,
                        death_date=c.death_date.date() if c.death_date else None,
                        birth_year=c.birth_date.year if c.birth_date else None,
                        death_year=c.death_date.year if c.death_date else None, **extra)


@router.post("/memorials/{mid}/cards", status_code=201, response_model=FullTreeNode)
def create(mid: int, data: NewCard, user=Depends(get_current_user), db=Depends(get_db)):
    if mid < 0:
        own_card(db, user, -mid, True)
    elif not db.query(Memorial.id).filter_by(id=mid, owner_id=user.id).first():
        raise HTTPException(403)
    label = (data.custom_label or "").strip()
    if data.relationship_type.value == "custom" and not label:
        raise HTTPException(422, "Укажите родство")
    card = RelativeCard(owner_id=user.id)
    fill(card, data)
    db.add(card)
    db.flush()
    db.add(CardLink(owner_id=user.id, source=mid, target=-card.id,
                    kind=data.relationship_type.value, label=label or None))
    db.commit()
    return card_node(card)


@router.patch("/cards/{cid}", response_model=FullTreeNode)
def update(cid: int, data: CardFields, user=Depends(get_current_user), db=Depends(get_db)):
    card = own_card(db, user, cid, True)
    fill(card, data)
    db.commit()
    return card_node(card)


def incident(db, uid, mid):
    return db.query(CardLink).filter(CardLink.owner_id == uid, or_(
        CardLink.source == mid, CardLink.target == mid))


@router.delete("/cards/{cid}", status_code=204)
def remove(cid: int, user=Depends(get_current_user), db=Depends(get_db)):
    card = own_card(db, user, cid, True)
    links = incident(db, user.id, -cid)
    if links.count() > 1:
        raise HTTPException(409, "Сначала удалите зависимые карточки")
    links.delete(synchronize_session=False)
    db.delete(card)
    db.commit()


@router.post("/cards/{cid}/convert", status_code=201)
def convert(cid: int, lang: str = Depends(get_lang), user=Depends(get_current_user), db=Depends(get_db)):
    db.query(User.id).filter_by(id=user.id).with_for_update().one()
    card = own_card(db, user, cid, True)
    if card.is_living:
        raise HTTPException(409, "Для живого родственника доступна только карточка")
    check_memorial_limit(user, db, lang)
    page = Memorial(owner_id=user.id, name=card.name, gender=card.gender, birth_date=card.birth_date,
                    death_date=card.death_date, is_public=False)
    db.add(page)
    db.flush()
    db.add(MemorialAccess(memorial_id=page.id, user_id=user.id, role=UserRole.OWNER))
    for link in incident(db, user.id, -cid).with_for_update().all():
        if link.source == -cid:
            link.source = page.id
        if link.target == -cid:
            link.target = page.id
        if min(link.source, link.target) > 0:
            if db.query(Memorial.id).filter(Memorial.owner_id == user.id,
                    Memorial.id.in_([link.source, link.target])).count() != 2:
                raise HTTPException(409, "Связь с исходным мемориалом недоступна")
            data = FamilyRelationshipCreate(related_memorial_id=link.target,
                relationship_type=link.kind, custom_label=link.label)
            validate_link(db, link.source, link.target, data.relationship_type, data.custom_label)
            store_link(db, link.source, link.target, data)
            db.delete(link)
    db.delete(card)
    db.commit()
    return {"memorial_id": page.id}


def card_edges(db, user, origins=None):
    if not user:
        return []
    q = db.query(CardLink).filter_by(owner_id=user.id)
    if origins is not None:
        q = q.filter(or_(CardLink.source.in_(origins), CardLink.target.in_(origins)))
    links = q.all()
    endpoints = {i for link in links for i in (link.source, link.target)}
    allowed = {i for i, in db.query(Memorial.id).filter(Memorial.owner_id == user.id, Memorial.id.in_(endpoints))}
    allowed.update(-i for i, in db.query(RelativeCard.id).filter(
        RelativeCard.owner_id == user.id, RelativeCard.id.in_([-n for n in endpoints if n < 0])))
    result = []
    for link in links:
        if not {link.source, link.target} <= allowed:
            continue
        for direction, (a, b, t) in enumerate(((link.source, link.target, link.kind),
                (link.target, link.source, REVERSE.get(link.kind, link.kind)))):
            result.append(SimpleNamespace(id=-(2*link.id+direction), memorial_id=a, related_memorial_id=b,
                relationship_type=RelationshipType(t), custom_label=link.label))
    return result


def index(db, user, root):
    if root < 0:
        own_card(db, user, -root)
    else:
        require_memorial_access(root, user, db, min_role=UserRole.VIEWER, allow_public=True)
    rows = visible_relationships(db, user) + card_edges(db, user)
    adj = defaultdict(set)
    for r in rows:
        adj[r.memorial_id].add(r.related_memorial_id)
        adj[r.related_memorial_id].add(r.memorial_id)
    prev = {root: None}
    todo = deque([root])
    while todo:
        current = todo.popleft()
        for other in adj[current]:
            if other not in prev:
                prev[other] = current
                todo.append(other)
    return prev, rows


@router.get("/memorials/{mid}/tree-search", response_model=list[FullTreeNode])
def search(mid: int, q: str = Query(min_length=1, max_length=255), user=Depends(get_current_user), db=Depends(get_db)):
    prev, _ = index(db, user, mid)
    def norm(s):
        return s.casefold().replace("ё", "е")
    words = norm(q).split()
    if not words:
        return []
    results = []
    for c in db.query(RelativeCard).filter(RelativeCard.owner_id == user.id,
            RelativeCard.id.in_([-i for i in prev if i < 0])):
        results.append(card_node(c))
    for m in db.query(Memorial).filter(Memorial.id.in_(list(prev))):
        results.append(FullTreeNode(memorial_id=m.id, generation=0, name=m.name,
            maiden_name=m.maiden_name, gender=m.gender, can_add_card=m.owner_id == user.id,
            birth_year=m.birth_date.year if m.birth_date else None,
            death_year=m.death_date.year if m.death_date else None, cover_photo_id=m.cover_photo_id))
    return [n for n in results if all(w in norm(f"{n.name} {n.maiden_name or ''} {n.birth_year or ''} {n.death_year or ''}") for w in words)]
