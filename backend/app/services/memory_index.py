"""Durable memory indexing inside the API process that owns embedded Qdrant."""
import asyncio
import hashlib
import logging
import time
import uuid

from app.config import settings
from app.db import SessionLocal
from app.models import Memory, Memorial, User
from app.services import ai_tasks

log = logging.getLogger(__name__)
_wakeup = None


def schedule(memory):
    """Call before committing the change. A newer revision supersedes the older job."""
    if memory.status != "approved":
        return None
    memory.embedding_job = uuid.uuid4().hex
    if _wakeup is not None:
        _wakeup.set()
    return memory.embedding_job


def reconcile(db):
    """Repair missing or stale points for active archives, preserving explicit deletions."""
    if settings.VECTOR_DB_PROVIDER != "qdrant":
        return 0
    client = ai_tasks.get_vector_db_client()
    count = 0
    after = 0
    while True:
        batch = db.query(Memory).join(Memorial, Memory.memorial_id == Memorial.id).join(
            User, User.id == Memorial.owner_id
        ).filter(User.is_demo.is_(False), Memory.id > after, Memory.status == "approved",
                 Memory.embedding_job.is_(None), Memory.embedding_id.isnot(None)
                 ).order_by(Memory.id).limit(100).all()
        if not batch:
            return count
        after = batch[-1].id
        ids = {ai_tasks.memory_vector_id(m.id, m.memorial_id): m for m in batch}
        points = {str(p.id): p.payload or {} for p in client.retrieve(
            collection_name=settings.QDRANT_COLLECTION_NAME, ids=list(ids),
            with_payload=True, with_vectors=False,
        )}
        for key, memory in ids.items():
            if memory.embedding_id != key:
                continue  # Some legacy records use an attribution tag.
            data = points.get(key, {})
            digest = data.get("content_sha256")
            same_content = (digest == hashlib.sha256(memory.content.encode()).hexdigest()
                            if digest else len(memory.content) <= 1000 and data.get("text") == memory.content)
            if not (same_content and data.get("memory_id") == memory.id
                    and data.get("memorial_id") == memory.memorial_id):
                schedule(memory)
                count += 1
        db.commit()


async def process(memory_id, job, sessions=SessionLocal):
    """No SQL connection is held during the remote embedding request."""
    if not job:
        return False
    with sessions() as db:
        row = db.query(Memory.memorial_id, Memory.content).filter_by(
            id=memory_id, status="approved", embedding_job=job).first()
        if not row:
            return False
        mid, text = row
    vector = await asyncio.wait_for(ai_tasks.get_embedding(text), timeout=45)
    with sessions() as db:
        memory = db.query(Memory).filter_by(
            id=memory_id, memorial_id=mid, status="approved", embedding_job=job,
        ).with_for_update().first()
        if not memory or memory.content != text:
            return False
        vector_id = await ai_tasks.upsert_memory_embedding(
            memory_id=memory_id, memorial_id=mid, text=text, title=memory.title, embedding=vector,
        )
        if not vector_id:
            raise RuntimeError("Vector store returned no ID")
        memory.embedding_id = vector_id
        memory.embedding_job = None
        db.commit()
        return True


def _pending():
    with SessionLocal() as db:
        return db.query(Memory.id, Memory.embedding_job).filter(
            Memory.embedding_job.isnot(None), Memory.status == "approved",
        ).order_by(Memory.id).all()


async def worker():
    global _wakeup
    _wakeup = asyncio.Event()
    try:
        await _run(_wakeup)
    finally:
        _wakeup = None


async def _run(wakeup):
    # One API process owns /data. All writes, searches and cleanup share its client.
    retry = {}
    check_index = True
    while True:
        wakeup.clear()
        try:
            if check_index:
                try:
                    with SessionLocal() as db:
                        log.info("Queued %d memory index repairs", reconcile(db))
                    check_index = False
                except Exception as exc:
                    log.warning("Memory index reconciliation failed (%s)", type(exc).__name__)
            jobs = await asyncio.to_thread(_pending)
            active = {job for _, job in jobs}
            retry = {key: value for key, value in retry.items() if key in active}
            for mid, job in jobs:
                attempts, after = retry.get(job, (0, 0))
                if after > time.monotonic():
                    continue
                try:
                    await process(mid, job)
                except Exception as exc:
                    delay = min(300, 5 * 2 ** min(attempts, 6))
                    retry[job] = attempts + 1, time.monotonic() + delay
                    log.warning("Index job %s failed (%s), retry in %ds", job, type(exc).__name__, delay)
        except Exception as exc:
            log.warning("Memory index polling failed (%s)", type(exc).__name__)
        try:
            timeout = 5 if retry or check_index else 20
            await asyncio.wait_for(wakeup.wait(), timeout=timeout)
        except asyncio.TimeoutError:
            pass
