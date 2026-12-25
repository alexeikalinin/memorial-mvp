"""Deliver the same authorized inbox used by the bell, including dated events."""
import asyncio
import logging
import time
from typing import Literal
from zoneinfo import ZoneInfo
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import Column, ForeignKey, Integer, JSON, String, or_
from sqlalchemy.exc import IntegrityError

from app.api.hub import notifications, preferences
from app.auth import get_current_user
from app.db import Base, SessionLocal, get_db
from app.limiter import limiter
from app.models import User
from app.services import push_delivery as delivery

router = APIRouter(prefix="/hub", tags=["push"])
logger = logging.getLogger(__name__)


class Device(Base):
    __tablename__ = "push_devices"
    installation = Column(String(128), primary_key=True)
    uid = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    token = Column(String(1024), nullable=False, unique=True)
    platform = Column(String(8), nullable=False)
    environment = Column(String(16), nullable=False)
    delivered = Column(JSON, nullable=False)
    due = Column(Integer, index=True, nullable=False)
    failures = Column(Integer, nullable=False, default=0)


class Registration(BaseModel):
    installation: str = Field(pattern=r"^[A-Za-z0-9_-]{32,128}$")
    platform: Literal["android", "ios"]
    environment: Literal["development", "production"]
    token: str = Field(pattern=r"^[A-Za-z0-9_:-]{32,1024}$")


@router.get("/push-status")
def status(user=Depends(get_current_user)):
    return delivery.status()


@router.put("/devices")
@limiter.limit("20/minute")
def register(request: Request, data: Registration, user=Depends(get_current_user), db=Depends(get_db)):
    token = data.token
    if data.platform == "ios":
        import re
        if not re.fullmatch("[0-9a-fA-F]{32,256}", token):
            raise HTTPException(422, "Проверьте регистрацию устройства")
        token = token.lower()
    if not delivery.available(data.platform, data.environment):
        raise HTTPException(503, "Доставка уведомлений пока не подключена")
    rows = db.query(Device).filter(or_(Device.token == token, Device.installation == data.installation)
                                   ).order_by(Device.installation).with_for_update().all()
    existing = None
    for row in rows:
        if row.installation == data.installation:
            existing = row
        else:
            db.delete(row)
    if existing and existing.uid != user.id:
        raise HTTPException(409, "Обновите регистрацию устройства")
    try:
        db.flush()
        if not existing:
            # Enabling alerts must never replay the account's historical inbox.
            existing = Device(installation=data.installation, uid=user.id, due=int(time.time()),
                              delivered=[n["id"] for n in notifications(user, db)["items"]])
            db.add(existing)
        existing.token, existing.platform, existing.environment = token, data.platform, data.environment
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Повторите регистрацию устройства")
    return {"ok": True}


@router.delete("/devices/{installation}")
def disconnect(installation: str, user=Depends(get_current_user), db=Depends(get_db)):
    db.query(Device).filter_by(uid=user.id, installation=installation).delete()
    db.commit()
    return {"ok": True}


def dispatch(db, device, provider, now):
    user = db.get(User, device.uid)
    if not user or not user.is_active:
        db.delete(device)
        return
    device.due = now + 45
    if not delivery.available(device.platform, device.environment):
        device.due = now + 900
        return
    inbox = notifications(user, db)["items"]
    hour = datetime.fromtimestamp(now, ZoneInfo(preferences(user, db).timezone)).hour
    present = {n["id"] for n in inbox}
    delivered = set(device.delivered) & present
    for item in inbox:
        key = item["id"]
        if key in delivered or item["read"]:
            continue
        if item["kind"] in ("birthday", "anniversary") and hour < 9:
            continue
        # One alert per scan. The bell keeps all decisions and groups signs.
        try:
            result = provider.deliver(device, key)
        except Exception:
            # Exceptions from providers may include a token in the URL.
            result = "retry"
        if result == "expired":
            db.delete(device)
            return
        if result == "sent":
            delivered.add(key)
            device.failures = 0
            device.due = now + 10
        else:
            device.failures = min(device.failures + 1, 8)
            device.due = now + min(3600, 30 * 2 ** device.failures)
            logger.warning("Push provider unavailable (%s), retry scheduled", device.platform)
        break
    device.delivered = sorted(delivered)


def process_one(provider):
    # Serialize delivery and registration changes per installation across replicas.
    with SessionLocal() as db:
        now = int(time.time())
        row = db.query(Device).filter(Device.due <= now).order_by(Device.due).with_for_update(
            skip_locked=True).first()
        if not row:
            return False
        try:
            with db.begin_nested():
                dispatch(db, row, provider, now)
        except Exception:
            row.due = now + 300
            logger.error("Could not prepare account push, retry scheduled")
        db.commit()
        return True


async def worker():
    if not any(delivery.status().values()):
        return
    with delivery.transport() as client:
        provider = delivery.Provider(client)
        while True:
            try:
                busy = await asyncio.to_thread(process_one, provider)
            except Exception:
                logger.error("Push queue unavailable")
                busy = False
            if not busy:
                await asyncio.sleep(5)
