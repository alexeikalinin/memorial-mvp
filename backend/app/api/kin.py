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

from app.api import hub
from app.auth import get_current_user, get_optional_user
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


class Privacy(Base):
    __tablename__ = "memorial_privacy"
    mid = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), primary_key=True)
    listed = Column(Boolean, nullable=False)
    allow_access = Column(Boolean, nullable=False)
    allow_family = Column(Boolean, nullable=False)
    allow_memories = Column(Boolean, nullable=False)


class PrivacyInput(BaseModel):
    allow_signs: bool | None = None
    allow_chat: bool | None = None
    allow_family_context: bool | None = None
    is_public: bool
    listed: bool
    allow_access: bool
    allow_family: bool
    allow_memories: bool
    town: str = Field("", max_length=100)


def permissions(db, page):
    pref = db.get(Privacy, page.id)
    row = configuration(db, page)
    mode = row.mode if row else "private"
    listed = page.is_public or mode == "search"
    discoverable = listed or mode == "code"
    extra = hub.profile(db,page.id)
    return dict(**{k:extra.get(k,v) for k,v in hub.SWITCHES.items()},is_public=page.is_public, town=row.town if row else "",
                listed=bool(page.is_public and page.death_date and (not pref or pref.listed)),
                allow_access=pref.allow_access if pref else bool(discoverable or not row),
                allow_family=pref.allow_family if pref else bool(discoverable),
                allow_memories=pref.allow_memories if pref else bool(listed))


def listing_filter():
    # Legacy clients could leave a listing flag behind on a closed page.
    return Memorial.is_public.is_(True) & or_(Privacy.listed.is_(True), Privacy.mid.is_(None))


@router.get("/{mid}/privacy")
def read_privacy(mid: int, user=Depends(get_current_user), db: Session = Depends(get_db)):
    return permissions(db, owner_page(db, mid, user))


@router.put("/{mid}/privacy")
def save_privacy(mid: int, data: PrivacyInput, user=Depends(get_current_user), db: Session = Depends(get_db)):
    page = owner_page(db, mid, user)
    data.listed = data.listed and data.is_public
    if data.listed and not page.death_date:
        raise HTTPException(422, "Для поиска по имени укажите дату ухода")
    row = db.get(Directory, mid)
    if not row:
        row = Directory(mid=mid)
        db.add(row)
    pref = db.get(Privacy, mid)
    if not pref:
        pref = Privacy(mid=mid)
        db.add(pref)
    for key in ("listed", "allow_access", "allow_family", "allow_memories"):
        setattr(pref, key, getattr(data, key))
    changes = {k:getattr(data,k) for k in hub.SWITCHES if getattr(data,k) is not None}
    if changes:
        hub.store(db,mid,changes)
    page.is_public = data.is_public
    row.owner = page.owner_id
    if "town" in data.model_fields_set or row.town is None:
        row.town = " ".join(data.town.split())
    row.mode = "public" if data.is_public else "private"
    row.code = None
    db.flush()
    result = permissions(db, page)
    db.commit()
    return result


@router.get("/{mid}/options")
def options(mid: int, user=Depends(get_optional_user), db: Session = Depends(get_db)):
    page = db.get(Memorial, mid)
    if not page:
        missing()
    prefs = permissions(db, page)
    if user and blocked(db, user.id).filter(Proposal.target == mid).first():
        return dict(allow_access=False, allow_family=False, allow_memories=False)
    return {key:prefs[key] for key in ("allow_access","allow_family","allow_memories","allow_signs","allow_chat")}


@router.get("/{mid}/share")
def shared_link(mid: int, user=Depends(get_optional_user), db: Session = Depends(get_db)):
    from app.auth import require_memorial_access
    from app.api.memorials import _build_public_memorial_url
    require_memorial_access(mid, user, db, allow_public=True)
    link = _build_public_memorial_url(mid)
    stream = io.BytesIO()
    qrcode.make(link).save(stream, format="PNG")
    return dict(link=link, qr="data:image/png;base64," + base64.b64encode(stream.getvalue()).decode())


@router.get("/center")
def center(user=Depends(get_current_user), db: Session = Depends(get_db)):
    from app.models import AccessRequest, AccessRequestStatus, OwnershipTransfer
    from app.services.account_erasure import StoryAuthor
    uid = user.id
    result = []
    def add(kind, row, page, detail, incoming=True, **extra):
        # A receipt is not a grant. A requester may know only a link or ID.
        title = page.name if incoming or page.is_public or page.owner_id == uid else f"Мемориал №{page.id}"
        result.append(dict(kind=kind, id=row.id, mid=page.id, title=title,
                           detail=detail, incoming=incoming, created=row.created_at, revision=str(row.created_at), **extra))

    for r in inbox(user, db):
        if r["status"] == "pending":
            result.append(dict(kind="kin", id=r["id"], mid=r["target"]["id"], title=r["target"]["name"],
                               detail=" · ".join(filter(None,[r["sender"], r["message"]])),
                               incoming=r["incoming"], role=r["role"], relationship=r["relationship_type"]))
    for r, page, author in db.query(AccessRequest, Memorial, User).join(
            Memorial, AccessRequest.memorial_id == Memorial.id).join(User, AccessRequest.user_id == User.id).filter(
            AccessRequest.status == AccessRequestStatus.PENDING, or_(Memorial.owner_id == uid, AccessRequest.user_id == uid)):
        add("access", r, page, " · ".join(filter(None,[author.full_name or author.username,r.message])),
            incoming=page.owner_id == uid, role=r.requested_role.value)
    for r, page in db.query(FamilyLinkRequest, Memorial).join(
            Memorial, FamilyLinkRequest.related_memorial_id == Memorial.id).filter(
            FamilyLinkRequest.status == "pending", FamilyLinkRequest.target_owner_id == Memorial.owner_id,
            or_(FamilyLinkRequest.target_owner_id == uid, FamilyLinkRequest.requester_id == uid)):
        origin = db.get(Memorial, r.memorial_id)
        if origin and origin.owner_id == r.source_owner_id:
            add("family", r, page, " · ".join(filter(None,[origin.name, r.notes,
                "Связь будет публичной" if r.is_public else "Частная связь"])), incoming=page.owner_id == uid, relationship=r.relationship_type.value)
    for r, page in db.query(OwnershipTransfer, Memorial).join(Memorial, OwnershipTransfer.memorial_id == Memorial.id).filter(
            OwnershipTransfer.status == "pending", OwnershipTransfer.from_user_id == Memorial.owner_id,
            or_(OwnershipTransfer.to_user_id == uid, OwnershipTransfer.from_user_id == uid)):
        incoming = r.to_user_id == uid
        other = db.get(User, r.from_user_id if incoming else r.to_user_id)
        add("transfer", r, page, (other.full_name or other.username) + " · " +
            ("Прежний владелец останется редактором" if r.keep_editor else "Прежний владелец потеряет доступ"), incoming=incoming)
    for r, page in db.query(Memory, Memorial).join(Memorial, Memory.memorial_id == Memorial.id).outerjoin(
            StoryAuthor, StoryAuthor.memory_id == Memory.id).filter(
            or_(Memorial.owner_id == uid, StoryAuthor.user_id == uid), Memory.status == "pending"):
        add("memory", r, page, "\n".join(filter(None,[r.contributor_name, r.title, r.content])), incoming=page.owner_id == uid)
    return result


def settings_result(db, page):
    row = configuration(db, page)
    mode = "public" if page.is_public else row.mode if row and row.mode == "code" else "private"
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
    if data.mode == "search":
        data.mode = "private"
    if db.get(Privacy, mid):
        raise HTTPException(409, "Обновите приложение для изменения приватности")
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


def card(m, row, uid, minimal=False, pref=None):
    return dict(id=m.id, name=m.name,
                allow_access=pref.allow_access if pref else True,
                allow_family=pref.allow_family if pref else True,
                allow_memories=pref.allow_memories if pref else not minimal, owned=m.owner_id == uid, is_public=m.is_public,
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
    return db.query(Memorial, Directory, Privacy).outerjoin(Privacy, Privacy.mid == Memorial.id).outerjoin(Directory,
        (Directory.mid == Memorial.id) & (Directory.owner == Memorial.owner_id)).filter(
        or_(Memorial.owner_id == uid,
            Memorial.death_date.isnot(None) & listing_filter()),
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
           birth_approx: bool = False, death_approx: bool = False, target: int | None = None, public_only: bool = False,
           user=Depends(get_current_user), db: Session = Depends(get_db)):
    if len(q.strip()) < 2 or len(q) > 255 or len(town) > 100 or len(q.split()) > 12:
        return []
    rows = filter_names(db, directory_query(db, user.id), q, town)
    if public_only:
        rows = rows.filter(Memorial.death_date.isnot(None), listing_filter())
    if target is not None:
        rows = rows.filter(Memorial.id == target)
    rows = rows.outerjoin(hub.Profile, hub.Profile.mid == Memorial.id)
    birth = func.coalesce(extract("year", Memorial.birth_date), hub.Profile.data["birth_year_only"].as_integer())
    death = func.coalesce(extract("year", Memorial.death_date), hub.Profile.data["death_year_only"].as_integer())
    if year:  # compatibility with older clients
        rows = rows.filter(or_(birth == year, death == year))
    for column, value, approx in ((birth, birth_year, birth_approx),
                                  (death, death_year, death_approx)):
        if value:
            delta = 5 if approx else 0
            rows = rows.filter(column.between(value-delta, value+delta))
    return [dict(card(m, d, user.id, pref=p), birth_year=by, death_year=dy)
            for m, d, p, by, dy in rows.add_columns(birth, death).order_by(Memorial.name, Memorial.id).limit(30)]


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
    return [card(m, d, user.id, pref=p) for m, d, p in rows if d and canonical(d.town) == city
            and sorted(canonical(m.name).split()) == name][:30]


class Contribution(BaseModel):
    content: str = Field(min_length=1, max_length=5000)


@router.post("/{mid}/memory", status_code=201)
@limiter.limit("8/minute")
def contribute(request: Request, mid: int, data: Contribution, user=Depends(get_current_user),
               db: Session = Depends(get_db)):
    page = db.query(Memorial).filter_by(id=mid).with_for_update().first()
    if not page or page.owner_id == user.id or not permissions(db,page)["allow_memories"] or not directory_query(db, user.id).filter(Memorial.id == mid).first():
        missing()
    content = data.content.strip()
    if not content:
        raise HTTPException(422, "Напишите воспоминание")
    author = user.full_name or user.username
    if db.query(Memory).filter_by(memorial_id=mid, status="pending", content=content,
                                  contributor_name=author).first():
        raise HTTPException(409, "Воспоминание уже на проверке")
    from app.services.account_erasure import remember_author
    story = Memory(memorial_id=mid, content=content, contributor_name=author, source="public", status="pending")
    db.add(story)
    remember_author(db, story, user.id)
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
    prefs = db.get(Privacy, target.id)
    if prefs and ((data.role and not prefs.allow_access) or (data.source_id and not prefs.allow_family)):
        missing()
    row = configuration(db, target)
    # Either owner of an approved pair may follow up without a new code.
    linked = not data.source_id and db.query(Proposal).filter(Proposal.linked.is_(True), or_(
        (Proposal.target == target.id) & (Proposal.sender == user.id) & (Proposal.recipient == target.owner_id),
        (Proposal.source == target.id) & (Proposal.recipient == user.id) & (Proposal.sender == target.owner_id)
    )).first()
    if not (linked or permissions(db, target)["listed"] or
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
    pages = {m.id:m for m in db.query(Memorial.id, Memorial.owner_id, Memorial.name, Memorial.is_public).filter(Memorial.id.in_(ids))}
    names = {u.id:u.full_name or u.username for u in db.query(User.id, User.full_name, User.username)
             .filter(User.id.in_({r.sender for r in rows}))}
    allowed = {i for (i,) in db.query(MemorialAccess.memorial_id).filter(
        MemorialAccess.user_id == user.id, MemorialAccess.memorial_id.in_(ids))}
    pending = {r.target for r in rows if r.sender == user.id and r.status == "pending" and r.role}
    def item(mid, proposed=False):
        if not mid:
            return None
        page = pages[mid]
        # An incoming kinship proposal explicitly identifies the offered relative.
        # Old receipts alone must not disclose names after revocation.
        visible = proposed or page.is_public or page.owner_id == user.id or mid in allowed
        return dict(id=mid, name=page.name if visible else f"Мемориал №{mid}")
    return [dict(id=r.id, incoming=r.recipient==user.id, sender=names.get(r.sender),
                 source=item(r.source, proposed=r.status == "pending"), target=item(r.target),
                 relationship_type=r.relationship_type,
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
    result = []
    if r.source:
        result.append("Родство подтверждено" if data.link else "Родство не подтверждено")
    if r.role:
        result.append("Доступ предоставлен" if data.role else "Доступ не предоставлен")
    hub.emit(db,r.sender,r.target,"family" if r.source else "access"," · ".join(result),"requests",r.id)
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
        hub.emit(db,r.sender if r.recipient==user.id else r.recipient,r.target,"family","Родственная связь удалена","requests",r.id)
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
    pages = {m.id:m for m in db.query(Memorial.id, Memorial.owner_id, Memorial.name, Memorial.is_public).filter(Memorial.id.in_(ids))}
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
