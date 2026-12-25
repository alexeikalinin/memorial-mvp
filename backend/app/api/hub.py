"""Per-account activity. Recheck access on every read, including saved links."""
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import Column, DateTime, ForeignKey, Integer, JSON, String, func, or_
from sqlalchemy.exc import IntegrityError
from app import models as m
from app.auth import get_current_user
from app.db import Base, get_db

router = APIRouter(prefix="/hub", tags=["hub"])


class Profile(Base):
    __tablename__ = "page_profiles"
    mid = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), primary_key=True)
    data = Column(JSON, nullable=False)


class Favorite(Base):
    __tablename__ = "saved_pages"
    uid = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    mid = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), primary_key=True)


class Preferences(Base):
    __tablename__ = "activity_preferences"
    uid = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    data = Column(JSON, nullable=False)


class Notice(Base):
    __tablename__ = "activity_events"
    id = Column(Integer, primary_key=True)
    uid = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    mid = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), index=True, nullable=False)
    kind = Column(String(20), nullable=False)
    text = Column(String(255), nullable=False)
    action = Column(String(20), nullable=False)
    ref = Column(Integer)
    created = Column(DateTime(timezone=True), server_default=func.now())


class Seen(Base):
    __tablename__ = "activity_seen"
    uid = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    key = Column(String(120), primary_key=True)


PERSON = {"surname", "given_name", "patronymic", "no_patronymic", "birth_year_only", "death_year_only"}
SWITCHES = dict(allow_signs=True, allow_chat=True, allow_family_context=False)


def profile(db, mid):
    record = db.get(Profile, mid)
    return record.data if record else {}


def store(db, mid, data):
    record = db.get(Profile, mid)
    if not record:
        record = Profile(mid=mid)
        db.add(record)
    record.data = {**(record.data or {}), **data}


def set_identity(db, page, values):
    fields = {k:values[k] for k in PERSON if k in values}
    if not fields and "name" not in values and not {"death_date","birth_date"} & values.keys():
        return
    data = {key: value for key, value in profile(db, page.id).items() if key in PERSON}
    parts = ["surname","given_name","patronymic"]
    if set(parts + ["no_patronymic"]) & fields.keys():
        data.update(fields)
        for k in parts:
            data[k] = " ".join((data.get(k) or "").split())
        if not data["surname"] or not data["given_name"] or bool(data["patronymic"]) == bool(data.get("no_patronymic")):
            raise HTTPException(422, "Укажите фамилию, имя и отчество или отметьте «Без отчества».")
        page.name = " ".join(data[k] for k in parts if data[k])
        if len(page.name) > 255:
            raise HTTPException(422, "ФИО длиннее 255 символов")
    elif data.get("surname") and page.name != " ".join(data[k] for k in parts if data.get(k)):
        # A legacy client changed the display name. Never infer name parts.
        data.update({k:None for k in parts+["no_patronymic"]})
    years = []
    for side in ("birth","death"):
        dt = getattr(page,side+"_date")
        key = side+"_year_only"
        year = None if dt else fields.get(key, data.get(key))
        if year and year > date.today().year:
            raise HTTPException(422, "Проверьте год")
        data[key] = year
        years.append(dt.year if dt else year)
    if all(years) and years[0] > years[1]:
        raise HTTPException(422, "Проверьте годы жизни")
    if fields or any(data.values()) or profile(db,page.id):
        store(db, page.id, data)


def emit(db, uid, mid, kind, text, action="open", ref=None):
    if uid:
        db.add(Notice(uid=uid, mid=mid, kind=kind, text=text, action=action, ref=ref))


def moderation(db, story, accepted):
    from app.services.account_erasure import StoryAuthor
    author = db.get(StoryAuthor, story.id)
    if author:
        emit(db, author.user_id, story.memorial_id, "memory",
             "Ваше воспоминание опубликовано" if accepted else "Семья отклонила воспоминание",
             "open" if accepted else "none", story.id)


def readable(db, uid):
    grants = db.query(m.MemorialAccess.memorial_id).filter_by(user_id=uid)
    return or_(m.Memorial.is_public.is_(True), m.Memorial.owner_id==uid, m.Memorial.id.in_(grants))


@router.get("/favorites")
def favorites(user=Depends(get_current_user),db=Depends(get_db)):
    return [dict(id=p.id,name=p.name) for p in db.query(m.Memorial).join(
        Favorite,Favorite.mid==m.Memorial.id).filter(Favorite.uid==user.id,readable(db,user.id)).order_by(m.Memorial.name)]


@router.put("/favorites/{mid}")
def save(mid:int,user=Depends(get_current_user),db=Depends(get_db)):
    if not db.query(m.Memorial).filter(m.Memorial.id==mid,readable(db,user.id)).first():
        raise HTTPException(404,"Страница недоступна")
    db.merge(Favorite(uid=user.id,mid=mid))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if not db.get(Favorite,(user.id,mid)):
            raise
    return {"ok":True}


@router.delete("/favorites/{mid}")
def forget(mid:int,user=Depends(get_current_user),db=Depends(get_db)):
    db.query(Favorite).filter_by(uid=user.id,mid=mid).delete()
    db.commit()
    return {"ok":True}


class Options(BaseModel):
    birthday: date | None = None
    greeting_mid: int | None = None
    anniversaries: bool = False
    signs: bool = True
    updates: bool = False
    timezone: str = Field(default="Europe/Minsk",max_length=64)


@router.get("/preferences")
def preferences(user=Depends(get_current_user),db=Depends(get_db)):
    row = db.get(Preferences,user.id)
    return Options(**(row.data if row else {}))


@router.put("/preferences")
def change(data:Options,user=Depends(get_current_user),db=Depends(get_db)):
    try:
        ZoneInfo(data.timezone)
    except (KeyError,ValueError):
        raise HTTPException(422,"Проверьте часовой пояс")
    if data.birthday and data.birthday > date.today():
        raise HTTPException(422,"Проверьте дату рождения")
    if data.greeting_mid is not None and (not data.birthday or not db.query(m.Memorial).filter_by(
            id=data.greeting_mid,owner_id=user.id).first()):
        raise HTTPException(422,"Укажите дату и свою страницу")
    db.merge(Preferences(uid=user.id,data=data.model_dump(mode="json")))
    db.commit()
    return data


def moments(db, user, prefs, today):
    if not prefs.anniversaries and not prefs.greeting_mid:
        return
    def same_day(day):
        return day and (day.month,day.day)==(today.month,today.day)
    for page in db.query(m.Memorial).filter_by(owner_id=user.id):
        if prefs.anniversaries:
            for key,day,title in [("birth",page.birth_date,"Сегодня день рождения"),("death",page.death_date,"Сегодня день памяти")]:
                if same_day(day) and day.year < today.year:
                    yield key,page,title,"anniversary"
        if page.id==prefs.greeting_mid and same_day(prefs.birthday):
            # Only quote an approved birthday memory. Never invent speech.
            story = db.query(m.Memory).filter_by(memorial_id=page.id,status="approved").filter(
                or_(m.Memory.content.ilike("%день рождения%"),m.Memory.content.ilike("%днём рождения%"),
                    m.Memory.content.ilike("%birthday%"))).order_by(m.Memory.id.desc()).first()
            text = "С днём рождения! Пусть сегодня рядом будут близкие и звучат добрые слова."
            if story:
                text += " Из семейных воспоминаний — «"+story.content[:180].strip()+("…" if len(story.content)>180 else "")+"»"
            yield "congratulations",page,text,"birthday"


@router.get("/notifications")
def notifications(user=Depends(get_current_user),db=Depends(get_db)):
    from app.api.kin import center
    uid=user.id
    prefs=preferences(user,db)
    zone=ZoneInfo(prefs.timezone)
    today=datetime.now(zone).date()
    items=[]
    def add(key,kind,mid,name,text,action,ref=None,when=None):
        dt=when or datetime.combine(today,datetime.min.time(),zone)
        items.append(dict(id=key,kind=kind,mid=mid,name=name,text=text,action=action,ref=ref,
                          created_at=(dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).isoformat()))
    for r in center(user,db):
        if not r["incoming"]:
            continue
        key=r["kind"]
        label=dict(memory="Новое воспоминание на проверку",access="Запрос доступа",family="Предложено родство",
                   transfer="Предложено владение страницей",kin="Предложено родство" if r.get("relationship") else "Запрос доступа")
        add(f"pending:{key}:{r['id']}:{r.get('revision','')}",key,r["mid"],r["title"],label[key],"review",r["id"],r.get("created"))
    for key,page,title,kind in moments(db,user,prefs,today):
        add(f"{key}:{page.id}:{today}",kind,page.id,page.name,title,"open")
    visible=db.query(m.Memorial.id).filter(readable(db,uid))
    events=db.query(Notice,m.Memorial,m.Memorial.id.in_(visible)).join(
        m.Memorial,m.Memorial.id==Notice.mid).filter(Notice.uid==uid).order_by(Notice.id.desc()).limit(300)
    signs={}
    for e,page,can_open in events:
        if e.kind=="sign":
            if prefs.signs and page.owner_id==uid:
                day=(e.created if e.created.tzinfo else e.created.replace(tzinfo=timezone.utc)).astimezone(zone).date()
                signs.setdefault((page.id,day),[]).append((e,page))
            continue
        if e.kind in ("material","voice") and page.owner_id!=uid:
            continue
        if e.kind=="material" and not prefs.updates:
            continue
        action=e.action if can_open or e.action=="requests" else "none"
        add(f"event:{e.id}",e.kind,e.mid,page.name if can_open else "Закрытая страница",e.text,action,e.ref,e.created)
    for group in signs.values():
        e,page=group[0]
        add(f"sign:{e.id}","sign",e.mid,page.name,f"Новые знаки памяти · {len(group)}","signs",None,e.created)
    if prefs.updates:
        for page in db.query(m.Memorial).join(m.MemorialVoice,m.MemorialVoice.memorial_id==m.Memorial.id).filter(
                m.Memorial.owner_id==uid):
            for voice in db.query(m.MemorialVoice).filter_by(memorial_id=page.id):
                if voice.state in ("ready","failed"):
                    add(f"voice:{voice.id}:{voice.state}","voice",page.id,page.name,
                        "Голос готов" if voice.state=="ready" else "Не удалось подготовить голос","voice",voice.id,voice.created_at)
    seen={key for key, in db.query(Seen.key).filter_by(uid=uid).filter(Seen.key.in_([i["id"] for i in items]))}
    for item in items:
        item["read"]=item["id"] in seen
    items.sort(key=lambda i:(i["action"]=="review", i["created_at"]),reverse=True)
    return dict(items=items,unread=sum(not i["read"] for i in items))


class Mark(BaseModel):
    ids: list[str] = Field(max_length=500)


@router.post("/read")
def mark(data:Mark,user=Depends(get_current_user),db=Depends(get_db)):
    wanted=set(data.ids)
    for row in notifications(user,db)["items"]:
        if not row["read"] and row["id"] in wanted:
            try:
                with db.begin_nested():
                    db.add(Seen(uid=user.id,key=row["id"]))
            except IntegrityError:
                pass
    db.commit()
    return {"ok":True}
