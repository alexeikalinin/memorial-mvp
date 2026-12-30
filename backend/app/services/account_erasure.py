"""Remove only the authenticated principal's archive. Retry external cleanup after commit."""
import asyncio
import hashlib
import hmac
import logging
from pathlib import Path

from sqlalchemy import Column, Integer, JSON, ForeignKey, or_, func
from app import models as m
from app.config import settings
from app.db import Base, SessionLocal
from app.services.generated_audio import generated_audio_dir


class Cleanup(Base):
    __tablename__ = "account_cleanup"
    id = Column(Integer, primary_key=True)
    tasks = Column(JSON, nullable=False)


class StoryAuthor(Base):
    __tablename__ = "story_authors"
    memory_id = Column(Integer, ForeignKey("memories.id", ondelete="CASCADE"), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)


def remember_author(db, story, uid):
    db.flush()
    db.add(StoryAuthor(memory_id=story.id, user_id=uid))


def collect_tasks(db, mids, cache_ids, memories):
    jobs = set()
    for media in db.query(m.Media).filter(m.Media.memorial_id.in_(mids)):
        for name in (media.file_path, media.thumbnail_path):
            if not name:
                continue
            if name.startswith(f"memorials/{media.memorial_id}/"):
                jobs.add(("s3", name))
            else:
                jobs.add(("local", name))
        stem = Path(media.file_path).stem
        for suffix in ("small", "medium", "large", "preview"):
            jobs.add(("local", f"uploads/thumbnails/{stem}_{suffix}.jpg"))
    for cache in db.query(m.AvatarAnswerCache).filter(m.AvatarAnswerCache.id.in_(cache_ids)):
        for item in (cache.audio_variants or {}).values():
            name = item.get("filename") if isinstance(item, dict) else item
            if name and Path(name).name == name and name.endswith(".mp3"):
                jobs.add(("audio", name))
                if settings.USE_S3:
                    jobs.add(("s3", "audio/" + name))
    for mid in mids:
        jobs.add(("speech", mid))
        if settings.USE_S3:
            jobs.add(("prefix", f"memorials/{mid}/"))
            jobs.add(("prefix", f"audio/chat_{mid}_"))
    for story in memories:
        if story.embedding_id or story.embedding_job:
            jobs.add(("vector", story.id, story.memorial_id))
    for voice in db.query(m.MemorialVoice).filter(m.MemorialVoice.memorial_id.in_(mids)):
        if voice.voice_id and not db.query(m.Memorial.id).filter(
                ~m.Memorial.id.in_(mids), m.Memorial.voice_id == voice.voice_id).first() and not db.query(
                m.MemorialVoice.id).filter(~m.MemorialVoice.memorial_id.in_(mids),
                                           m.MemorialVoice.voice_id == voice.voice_id).first():
            jobs.add(("voice", voice.voice_id, voice.provider))
    return list(jobs)


def wipe(db, user):
    from app.api.kin import Proposal, Directory, Privacy
    uid = user.id
    mids = [i for i, in db.query(m.Memorial.id).filter_by(owner_id=uid).order_by(m.Memorial.id).with_for_update()]
    authored = db.query(StoryAuthor.memory_id).filter_by(user_id=uid)
    memories = db.query(m.Memory).filter(or_(m.Memory.memorial_id.in_(mids), m.Memory.id.in_(authored))).all()
    stories = [r.id for r in memories]
    cache_ids = [i for i, in db.query(m.AvatarAnswerCache.id).filter(or_(
        m.AvatarAnswerCache.owner_id == uid, m.AvatarAnswerCache.memorial_id.in_(mids)))]
    tasks = collect_tasks(db, mids, cache_ids, memories)
    def remove(model, *conditions):
        db.query(model).filter(or_(*conditions)).delete(synchronize_session=False)

    from app.api.hub import Favorite, Notice, Seen, Profile, Preferences
    remove(Profile, Profile.mid.in_(mids))
    for model in (Favorite, Notice):
        remove(model, model.uid == uid, model.mid.in_(mids))
    from app.api.push import Device
    for model in (Seen, Preferences, Device):
        remove(model, model.uid == uid)
    remove(m.FeaturedAvatarAnswer, m.FeaturedAvatarAnswer.cache_id.in_(cache_ids), m.FeaturedAvatarAnswer.memorial_id.in_(mids))
    remove(m.AvatarAnswerCache, m.AvatarAnswerCache.id.in_(cache_ids))
    remove(m.StoryRecording, m.StoryRecording.user_id == uid, m.StoryRecording.memory_id.in_(stories))
    remove(m.MemoryAudioReply, m.MemoryAudioReply.memory_id.in_(stories))
    remove(StoryAuthor, StoryAuthor.memory_id.in_(stories))
    remove(m.StoryDraft, m.StoryDraft.user_id == uid, m.StoryDraft.memorial_id.in_(mids))
    remove(m.Memory, m.Memory.id.in_(stories))
    remove(m.CardLink, m.CardLink.owner_id == uid, m.CardLink.source.in_(mids), m.CardLink.target.in_(mids))
    remove(m.RelativeCard, m.RelativeCard.owner_id == uid)
    remove(Proposal, Proposal.sender == uid, Proposal.recipient == uid, Proposal.source.in_(mids), Proposal.target.in_(mids))
    for model in (Privacy, Directory):
        remove(model, model.mid.in_(mids))
    remove(m.FamilyLinkPrivacy, m.FamilyLinkPrivacy.memorial_low.in_(mids), m.FamilyLinkPrivacy.memorial_high.in_(mids))
    remove(m.FamilyRelationship, m.FamilyRelationship.memorial_id.in_(mids), m.FamilyRelationship.related_memorial_id.in_(mids))
    remove(m.FamilyLinkRequest, m.FamilyLinkRequest.memorial_id.in_(mids), m.FamilyLinkRequest.related_memorial_id.in_(mids),
           m.FamilyLinkRequest.requester_id == uid, m.FamilyLinkRequest.source_owner_id == uid,
           m.FamilyLinkRequest.target_owner_id == uid, m.FamilyLinkRequest.reviewed_by == uid)
    remove(m.OwnershipTransfer, m.OwnershipTransfer.memorial_id.in_(mids), m.OwnershipTransfer.from_user_id == uid,
           m.OwnershipTransfer.to_user_id == uid)
    remove(m.MemorialAccessEvent, m.MemorialAccessEvent.memorial_id.in_(mids), m.MemorialAccessEvent.actor_id == uid,
           m.MemorialAccessEvent.target_user_id == uid)
    for model, field in ((m.MemorialAccess, "granted_by"), (m.AccessRequest, "reviewed_by")):
        remove(model, model.memorial_id.in_(mids), model.user_id == uid)
        db.query(model).filter(getattr(model, field) == uid).update({field:None}, synchronize_session=False)
    key = hmac.new(settings.SECRET_KEY.encode(), f"user:{uid}".encode(), hashlib.sha256).hexdigest()
    remove(m.MemorialSign, m.MemorialSign.memorial_id.in_(mids), m.MemorialSign.visitor_key == key)
    db.query(m.Memorial).filter_by(owner_id=uid).update({"cover_photo_id":None}, synchronize_session=False)
    for model in (m.GuestChatUsage, m.MemorialInvite, m.MemorialVoice, m.Media):
        remove(model, model.memorial_id.in_(mids))
    remove(m.Memorial, m.Memorial.owner_id == uid)
    remove(m.UserUsage, m.UserUsage.user_id == uid)
    remove(m.WaitlistSignup, func.lower(m.WaitlistSignup.email) == user.email.lower())
    for name in ("google_web_tickets","google_web_attempts","mobile_google_attempts",
                 "yandex_tickets","yandex_attempts","yandex_identities"):
        table = Base.metadata.tables[name]
        db.execute(table.delete().where(table.c.user_id == uid))
    remove(m.User, m.User.id == uid)
    job = Cleanup(tasks=tasks)
    db.add(job)
    db.flush()
    job_id = job.id
    db.commit()
    return mids, job_id


def erase_local(path, root):
    if path.is_file():
        if not path.resolve().is_relative_to(root.resolve()):
            raise ValueError("Unexpected file location")
        path.unlink(missing_ok=True)


async def perform(task):
    kind, value, *args = task
    if kind == "local":
        erase_local(Path(value), Path("uploads"))
    elif kind == "audio":
        for root in (Path("uploads/audio"), generated_audio_dir()):
            erase_local(root / value, root)
    elif kind == "speech":
        for root in (Path("uploads/audio"), generated_audio_dir()):
            for path in root.glob(f"chat_{value}_*.mp3"):
                erase_local(path, root)
    elif kind == "s3":
        from app.services.s3_service import delete_file_from_s3
        return await asyncio.to_thread(delete_file_from_s3, value)
    elif kind == "prefix":
        await asyncio.to_thread(clear_prefix, value)
    elif kind == "voice":
        from app.services.ai_tasks import delete_custom_voice
        return await delete_custom_voice(value, args[0])
    elif kind == "vector":
        from app.services.ai_tasks import delete_memory_embedding
        return await delete_memory_embedding(value, args[0])
    return True


def clear_prefix(prefix):
    from app.services.s3_service import get_s3_client
    client = get_s3_client()
    for page in client.get_paginator("list_objects_v2").paginate(Bucket=settings.S3_BUCKET_NAME, Prefix=prefix):
        for obj in page.get("Contents", []):
            if obj["Key"].startswith(prefix):
                client.delete_object(Bucket=settings.S3_BUCKET_NAME, Key=obj["Key"])


async def drain(db, job_id):
    job = db.query(Cleanup).filter_by(id=job_id).with_for_update(skip_locked=True).first()
    if not job:
        return
    retry = []
    for task in job.tasks:
        try:
            if await perform(task):
                continue
        except Exception:
            logging.warning("Account cleanup retry needed for job %s", job_id)
        retry.append(task)
    if retry:
        job.tasks = retry
    else:
        db.delete(job)
    db.commit()


async def run_cleanup(job_id):
    with SessionLocal() as db:
        await drain(db, job_id)


async def retry_cleanup():
    while True:
        await asyncio.sleep(300)
        try:
            with SessionLocal() as db:
                ids = [i for i, in db.query(Cleanup.id)]
            for job_id in ids:
                await run_cleanup(job_id)
        except Exception:
            logging.exception("Account cleanup deferred")
