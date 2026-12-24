"""Discovery cards and consent. A search result/code never grants a memorial ACL."""
from datetime import date, datetime, time, timezone
import base64
import io
import secrets
from typing import Literal

import qrcode
from fastapi import APIRouter, Query, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import Boolean, Column, ForeignKey, Integer, String, or_, func, extract
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.db import Base, get_db
from app.limiter import limiter
from app.models import (User, Memory, Memorial, MemorialAccess, MemorialAccessEvent, UserRole,
                        FamilyRelationship, FamilyLinkPrivacy, FamilyLinkRequest)
from app.services.family_graph import validate_link, store_link, REVERSE

router = APIRouter(prefix="/kin", tags=["kin"])
Role = Literal["viewer", "editor"]
Relation = Literal["parent", "child", "spouse", "sibling"]
Mode = Literal["private", "code", "search", "public"]


class Directory(Base):
    __tablename__ = "kin_directory"
    mid = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), primary_key=True)
    owner = Column(Integer, nullable=False)
    mode = Column(String(10), nullable=False)
    town = Column(String(100), nullable=False)
    code = Column(String(24), unique=True)


class Proposal(Base):
    __tablename__ = "kin_proposals"
    id = Column(Integer, primary_key=True)
    sender = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    recipient = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    source = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), index=True)
    target = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), index=True, nullable=False)
    relationship_type = Column(String(12))
    role = Column(String(10))
    granted = Column(String(10))
    message = Column(String(500))
    status = Column(String(12), default="pending")
    pending = Column(String(80), unique=True)
    linked = Column(Boolean, default=False)
    blocked = Column(Boolean, default=False)
    custom_label = notes = nickname_for_visitor = None
    is_public = False


class Settings(BaseModel):
    mode: Mode
    town: str = Field("", max_length=100)
    rotate: bool = False


class Code(BaseModel):
    code: str = Field(max_length=150)


class Send(BaseModel):
    source_id: int | None = None
    target_id: int
    relationship_type: Relation | None = None
    role: Role | None = None
    message: str = Field("", max_length=500)
    code: str | None = Field(None, max_length=150)


class Decision(BaseModel):
    link: bool = False
    role: Role | None = None
    block: bool = False


def missing():
    raise HTTPException(404, "Страница или заявка недоступна")


def owner_page(db, mid, user):
    page = db.query(Memorial).filter_by(id=mid, owner_id=user.id).with_for_update().first()
    if not page:
        missing()
    return page


def configuration(db, page):
    row = db.get(Directory, page.id)
    return row if row and row.owner == page.owner_id else None


def settings_result(db, page):
    row = configuration(db, page)
    mode = "public" if page.is_public else row.mode if row and row.mode != "public" else "private"
    result = dict(mode=mode, town=row.town if row else "", code=None, link=None, qr=None)
    if mode == "code" and row.code:
        link = "https://vspomin.ai/app/kin#" + row.code
        output = io.BytesIO()
        qrcode.make(link).save(output, format="PNG")
        result.update(code=row.code, link=link, qr="data:image/png;base64," +
                      base64.b64encode(output.getvalue()).decode())
    return result


@router.get("/{mid}/settings")
def settings(mid: int, user=Depends(get_current_user), db: Session = Depends(get_db)):
    return settings_result(db, owner_page(db, mid, user))


def invalidate(db, mid):
    db.query(Proposal).filter_by(target=mid, status="pending").update(
        {"status": "cancelled", "pending": None})


@router.put("/{mid}/settings")
def configure(mid: int, data: Settings, user=Depends(get_current_user), db: Session = Depends(get_db)):
    page = owner_page(db, mid, user)
    if data.mode == "search" and not page.death_date:
        raise HTTPException(422, "Для поиска по имени укажите дату ухода")
    row = db.get(Directory, mid)
    if not row:
        row = Directory(mid=mid)
        db.add(row)
    if row.mode != data.mode or row.owner != user.id or data.rotate:
        with db.no_autoflush:
            invalidate(db, mid)
        row.code = None
    row.mode, row.town, row.owner = data.mode, data.town.strip(), user.id
    if row.mode == "code" and not row.code:
        row.code = "VSP-" + "-".join("".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789")
                                            for _ in range(4)) for _ in range(4))
    page.is_public = data.mode == "public"
    db.flush()
    result = settings_result(db, page)
    db.commit()
    return result


def normalized(code):
    value = "".join(c for c in code.split("#")[-1].upper() if c.isalnum())
    return "VSP-" + "-".join(value[i:i+4] for i in range(3,19,4)) if len(value)==19 and value.startswith("VSP") else ""


def card(m, row, uid, minimal=False):
    return dict(id=m.id, name=m.name, owned=m.owner_id == uid, is_public=m.is_public,
                maiden_name=None if minimal else m.maiden_name,
                birth_year=m.birth_date.year if not minimal and m.birth_date else None,
                death_year=m.death_date.year if not minimal and m.death_date else None,
                town=row.town if row and not minimal else None)


def blocked(db, uid):
    return db.query(Proposal.target).filter_by(sender=uid, blocked=True)


@router.post("/resolve")
@limiter.limit("20/minute")
def resolve(request: Request, data: Code, user=Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.query(Directory).filter_by(code=normalized(data.code), mode="code").filter(
        ~Directory.mid.in_(blocked(db, user.id))).first()
    page = db.get(Memorial, row.mid) if row else None
    return [card(page, row, user.id, True)] if page and row.owner == page.owner_id else []


def directory_query(db, uid):
    return db.query(Memorial, Directory).outerjoin(Directory,
        (Directory.mid == Memorial.id) & (Directory.owner == Memorial.owner_id)).filter(
        or_(Memorial.owner_id == uid,
            Memorial.death_date.isnot(None) & or_(Memorial.is_public.is_(True), Directory.mode == "search")),
        ~Memorial.id.in_(blocked(db, uid)))


def canonical(value):
    return " ".join(value.lower().replace("ё", "е").split())


def filter_names(db, rows, q, town=""):
    if db.bind.dialect.name == "sqlite":
        db.connection().connection.driver_connection.create_function("kin_lower", 1, lambda v: (v or "").lower())
        lower = func.kin_lower
    else:
        lower = func.lower

    def matches(col, value):
        return func.replace(lower(col), "ё", "е").contains(canonical(value), autoescape=True)

    for part in q.split():
        rows = rows.filter(or_(matches(Memorial.name, part), matches(Memorial.maiden_name, part)))
    for part in town.split():
        rows = rows.filter(matches(Directory.town, part))
    return rows


@router.get("/search")
@limiter.limit("60/minute")
def search(request: Request, q: str = "", year: int | None = None, town: str = "",
           birth_year: int | None = Query(None, ge=1, le=9999),
           death_year: int | None = Query(None, ge=1, le=9999),
           birth_approx: bool = False, death_approx: bool = False, target: int | None = None,
           user=Depends(get_current_user), db: Session = Depends(get_db)):
    if len(q.strip()) < 2 or len(q) > 255 or len(town) > 100 or len(q.split()) > 12:
        return []
    rows = filter_names(db, directory_query(db, user.id), q, town)
    if target is not None:
        rows = rows.filter(Memorial.id == target)
    if year:  # compatibility with older clients
        rows = rows.filter(or_(extract("year", Memorial.birth_date) == year, extract("year", Memorial.death_date) == year))
    for column, value, approx in ((Memorial.birth_date, birth_year, birth_approx),
                                  (Memorial.death_date, death_year, death_approx)):
        if value:
            delta = 5 if approx else 0
            rows = rows.filter(extract("year", column).between(value-delta, value+delta))
    return [card(m, d, user.id) for m, d in rows.order_by(Memorial.name, Memorial.id).limit(30)]


class Match(BaseModel):
    name: str = Field(max_length=255)
    birth_date: date
    death_date: date
    birth_city: str = Field(max_length=100)


@router.post("/matches")
@limiter.limit("20/minute")
def matches(request: Request, data: Match, user=Depends(get_current_user), db: Session = Depends(get_db)):
    # The requesting user must already be allowed to find the person.
    city = canonical(data.birth_city)
    name = sorted(canonical(data.name).split())
    if not name or not city:
        return []
    rows = directory_query(db, user.id)
    for column, day in ((Memorial.birth_date, data.birth_date), (Memorial.death_date, data.death_date)):
        rows = rows.filter(column.between(datetime.combine(day, time.min, timezone.utc),
                                          datetime.combine(day, time.max, timezone.utc)))
    return [card(m, d, user.id) for m, d in rows if d and canonical(d.town) == city
            and sorted(canonical(m.name).split()) == name][:30]


class Contribution(BaseModel):
    content: str = Field(min_length=1, max_length=5000)


@router.post("/{mid}/memory", status_code=201)
@limiter.limit("8/minute")
def contribute(request: Request, mid: int, data: Contribution, user=Depends(get_current_user),
               db: Session = Depends(get_db)):
    page = db.query(Memorial).filter_by(id=mid).with_for_update().first()
    if not page or page.owner_id == user.id or not directory_query(db, user.id).filter(Memorial.id == mid).first():
        missing()
    content = data.content.strip()
    if not content:
        raise HTTPException(422, "Напишите воспоминание")
    author = user.full_name or user.username
    if db.query(Memory).filter_by(memorial_id=mid, status="pending", content=content,
                                  contributor_name=author).first():
        raise HTTPException(409, "Воспоминание уже на проверке")
    db.add(Memory(memorial_id=mid, content=content, contributor_name=author,
                  source="public", status="pending"))
    db.commit()
    return {"status": "pending"}


@router.post("/requests", status_code=201)
@limiter.limit("15/minute")
def send(request: Request, data: Send, user=Depends(get_current_user), db: Session = Depends(get_db)):
    if (data.source_id is None) != (data.relationship_type is None) or not (data.role or data.relationship_type):
        raise HTTPException(422, "Выберите родство или доступ")
    pages = {m.id:m for m in db.query(Memorial).filter(Memorial.id.in_(
        [data.source_id, data.target_id])).order_by(Memorial.id).with_for_update()}
    target = pages.get(data.target_id)
    if not target or blocked(db, user.id).filter(Proposal.target == target.id).first():
        missing()
    row = configuration(db, target)
    # Either owner of an approved pair may follow up without a new code.
    linked = not data.source_id and db.query(Proposal).filter(Proposal.linked.is_(True), or_(
        (Proposal.target == target.id) & (Proposal.sender == user.id) & (Proposal.recipient == target.owner_id),
        (Proposal.source == target.id) & (Proposal.recipient == user.id) & (Proposal.sender == target.owner_id)
    )).first()
    if not (linked or (target.death_date and (target.is_public or (row and row.mode == "search"))) or
            (row and row.mode == "code" and row.code and row.code == normalized(data.code or ""))):
        missing()
    if target.owner_id == user.id:
        raise HTTPException(409, "Это ваша страница")
    if not data.source_id:
        acl = db.query(MemorialAccess).filter_by(memorial_id=target.id, user_id=user.id).first()
        if acl and (acl.role != UserRole.VIEWER or data.role != "editor"):
            raise HTTPException(409, "Доступ уже предоставлен")
    key = f"access:{user.id}:{target.id}"
    if data.source_id is not None:
        source = pages.get(data.source_id)
        if not source or source.owner_id != user.id:
            missing()
        a, b = sorted((source.id, target.id))
        key = f"pair:{a}:{b}"
        if db.query(FamilyLinkRequest).filter(FamilyLinkRequest.status=="pending",
                FamilyLinkRequest.memorial_id.in_([a,b]), FamilyLinkRequest.related_memorial_id.in_([a,b])).first():
            raise HTTPException(409, "Заявка на эту связь уже отправлена")
        if not data.message.strip():
            raise HTTPException(422, "Расскажите семье, как вы связаны")
        validate_link(db, source.id, target.id, data.relationship_type)
    proposal = Proposal(sender=user.id, recipient=target.owner_id, source=data.source_id, target=target.id,
                        relationship_type=data.relationship_type, message=data.message.strip(), role=data.role, pending=key)
    db.add(proposal)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Заявка уже отправлена")
    return {"id": proposal.id, "status":"pending"}


def proposals(db, uid):
    return db.query(Proposal).filter(or_(Proposal.sender == uid, Proposal.recipient == uid))


@router.get("/requests")
def inbox(user=Depends(get_current_user), db: Session = Depends(get_db)):
    rows = proposals(db, user.id).order_by(Proposal.id.desc()).all()
    ids = {i for r in rows for i in (r.source, r.target) if i}
    pages = {m.id:m for m in db.query(Memorial.id, Memorial.owner_id, Memorial.name).filter(Memorial.id.in_(ids))}
    names = {u.id:u.full_name or u.username for u in db.query(User.id, User.full_name, User.username)
             .filter(User.id.in_({r.sender for r in rows}))}
    allowed = {i for (i,) in db.query(MemorialAccess.memorial_id).filter(
        MemorialAccess.user_id == user.id, MemorialAccess.memorial_id.in_(ids))}
    pending = {r.target for r in rows if r.sender == user.id and r.status == "pending" and r.role}
    def item(mid):
        return dict(id=mid, name=pages[mid].name) if mid else None
    return [dict(id=r.id, incoming=r.recipient==user.id, sender=names.get(r.sender),
                 source=item(r.source), target=item(r.target), relationship_type=r.relationship_type,
                 message=r.message, role=r.role, status=r.status, linked=r.linked, granted=r.granted,
                 can_open=(r.source if r.recipient == user.id else r.target) in allowed,
                 awaiting_access=(r.source if r.recipient == user.id else r.target) in pending,
                 blocked=r.recipient==user.id and r.blocked)
            for r in rows if r.target in pages and pages[r.target].owner_id==r.recipient and
            (not r.source or (r.source in pages and pages[r.source].owner_id==r.sender))]


def locked(db, uid, rid):
    r = proposals(db, uid).filter_by(id=rid).first()
    if not r:
        missing()
    owners = dict(db.query(Memorial.id, Memorial.owner_id).filter(Memorial.id.in_(
        [r.source, r.target])).order_by(Memorial.id).with_for_update().all())
    if owners.get(r.target)!=r.recipient or (r.source and owners.get(r.source)!=r.sender):
        missing()
    return proposals(db, uid).filter_by(id=rid).populate_existing().with_for_update().one()


@router.post("/requests/{rid}/respond")
def respond(rid: int, data: Decision, user=Depends(get_current_user), db: Session = Depends(get_db)):
    r = locked(db, user.id, rid)
    if r.recipient != user.id:
        missing()
    if r.status != "pending":
        raise HTTPException(409, "Заявка уже обработана")
    if ((data.link and not r.source) or (data.role and not r.role) or
            (data.role == "editor" and r.role != "editor") or (data.block and (data.role or data.link))):
        raise HTTPException(422, "Проверьте выбранные разрешения")
    if data.link:
        validate_link(db, r.source, r.target, r.relationship_type)
        store_link(db, r.source, r.target, r)
        r.linked = True
    if data.role:
        acl = db.query(MemorialAccess).filter_by(memorial_id=r.target, user_id=r.sender).with_for_update().first()
        if not acl:
            acl = MemorialAccess(memorial_id=r.target, user_id=r.sender)
            db.add(acl)
        if acl.role not in (UserRole.OWNER, UserRole.EDITOR):
            acl.role = UserRole(data.role)
            acl.granted_by = user.id
            db.add(MemorialAccessEvent(memorial_id=r.target, actor_id=user.id, target_user_id=r.sender,
                                       action="kin_grant_"+data.role))
        r.granted = acl.role.value
    r.status = "accepted" if data.link or data.role else "rejected"
    r.pending = None
    r.blocked = data.block
    if data.block:
        db.query(Proposal).filter_by(sender=r.sender, target=r.target, status="pending").update(
            {"status":"rejected", "pending":None})
    db.commit()
    return {"status":r.status}


@router.post("/requests/{rid}/unblock")
def unblock(rid: int, user=Depends(get_current_user), db: Session = Depends(get_db)):
    r = locked(db, user.id, rid)
    if r.recipient != user.id:
        missing()
    r.blocked = False
    db.commit()
    return {"blocked":False}


@router.delete("/requests/{rid}", status_code=204)
def cancel(rid: int, user=Depends(get_current_user), db: Session = Depends(get_db)):
    r = locked(db, user.id, rid)
    if r.status == "pending" and r.sender == user.id:
        r.status, r.pending = "cancelled", None
    elif r.linked:
        for a,b,t in [(r.source,r.target,r.relationship_type),(r.target,r.source,REVERSE[r.relationship_type])]:
            db.query(FamilyRelationship).filter_by(memorial_id=a, related_memorial_id=b,
                                                     relationship_type=t).delete(synchronize_session=False)
        low, high = sorted((r.source, r.target))
        if not db.query(FamilyRelationship).filter_by(memorial_id=low, related_memorial_id=high).first():
            db.query(FamilyLinkPrivacy).filter_by(memorial_low=low, memorial_high=high).delete()
        r.linked = False
    else:
        raise HTTPException(409, "Заявка уже обработана")
    db.commit()


def add_private_leaves(db, user, nodes, edges):
    """Only the two owners see the opposite name. Never traverse the hidden branch."""
    from app.schemas import FullTreeNode, FullTreeEdge
    if not user:
        return
    visible = {n.memorial_id:n.generation for n in nodes}
    seen = set(visible)
    rows = proposals(db, user.id).filter(Proposal.linked.is_(True), or_(
        Proposal.source.in_(visible), Proposal.target.in_(visible))).all()
    ids = {mid for r in rows for mid in (r.source,r.target)}
    pages = {m.id:m for m in db.query(Memorial.id, Memorial.owner_id, Memorial.name).filter(Memorial.id.in_(ids))}
    for r in rows:
        if (r.source not in pages or r.target not in pages or pages[r.source].owner_id != r.sender or
                pages[r.target].owner_id != r.recipient):
            continue
        a,b,t = r.source,r.target,r.relationship_type
        if user.id == r.recipient:
            a,b,t = b,a,REVERSE[t]
        if a not in visible or b in visible:
            continue
        if b not in seen:
            nodes.append(FullTreeNode(memorial_id=b, name=pages[b].name, restricted=True,
                                      generation=visible[a]+{"parent":-1,"child":1}.get(t,0)))
            seen.add(b)
        edges.append(FullTreeEdge(source=a,target=b,type=t))
