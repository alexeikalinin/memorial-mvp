"""Only synthetic records, fake embeddings and an isolated Qdrant directory."""
import asyncio
from unittest.mock import AsyncMock

import pytest
from app.models import Memory, Media, MediaType, UserUsage
from app.config import settings
from app.services import ai_tasks, memory_index
from sqlalchemy.orm import sessionmaker


@pytest.fixture
def local_index(db_session, monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "QDRANT_LOCAL_PATH", str(tmp_path / "vectors"))
    monkeypatch.setattr(settings, "VECTOR_DB_PROVIDER", "qdrant")
    monkeypatch.setattr(ai_tasks, "get_embedding", AsyncMock(return_value=[1.0] + [0.0] * 1535))
    yield sessionmaker(bind=db_session.get_bind())
    ai_tasks.close_local_vectors()


def test_job_survives_failure_and_restart(local_index, client, memorial, db_session):
    mid = memorial["id"]
    response = client.post(f"/api/v1/memorials/{mid}/memories", json={"content": "On the lake"})
    ident = response.json()["id"]
    job = db_session.get(Memory, ident).embedding_job
    ai_tasks.get_embedding.side_effect = TimeoutError()
    with pytest.raises(TimeoutError):
        asyncio.run(memory_index.process(ident, job, local_index))
    with local_index() as db:
        assert db.get(Memory, ident).embedding_job == job
    ai_tasks.get_embedding.side_effect = None
    assert asyncio.run(memory_index.process(ident, job, local_index))
    assert not asyncio.run(memory_index.process(ident, job, local_index))
    ai_tasks.close_local_vectors()
    hits = asyncio.run(ai_tasks.search_similar_memories([1.0] + [0.0] * 1535, memorial_id=mid))
    assert [row["text"] for row in hits] == ["On the lake"]
    assert client.get(f"/api/v1/embeddings/memorials/{mid}/status").json()["pending"] == 0
    assert client.delete(f"/api/v1/memorials/{mid}/memories/{ident}").status_code == 204
    assert not asyncio.run(ai_tasks.search_similar_memories([1.0] + [0.0] * 1535, memorial_id=mid))


@pytest.mark.parametrize("event", ["edit", "delete", "pending"])
def test_worker_rechecks_after_provider_call(event, local_index, client, memorial, db_session, monkeypatch):
    mid = memorial["id"]
    url = f"/api/v1/memorials/{mid}/memories"
    ident = client.post(url, json={"content": "Old version"}).json()["id"]
    job = db_session.get(Memory, ident).embedding_job

    async def delayed(text):
        assert text == "Old version"
        with local_index() as db:
            row = db.get(Memory, ident)
            if event == "edit":
                row.content = "Latest version"
                memory_index.schedule(row)
            elif event == "delete":
                db.delete(row)
            else:
                row.status = "pending"
            db.commit()
        return [1.0] + [0.0] * 1535

    monkeypatch.setattr(ai_tasks, "get_embedding", delayed)
    write = AsyncMock()
    monkeypatch.setattr(ai_tasks, "upsert_memory_embedding", write)
    assert not asyncio.run(memory_index.process(ident, job, local_index))
    assert not asyncio.run(memory_index.process(ident, job, local_index))
    write.assert_not_awaited()


def test_reconcile_partial_index_excludes_pending_and_deletes(local_index, memorial):
    mid = memorial["id"]
    with local_index() as db:
        for i, status in enumerate(["approved", "pending", "approved", "approved"]):
            story = Memory(memorial_id=mid, content="An old account", status=status)
            db.add(story)
            db.flush()
            if i != 2:
                story.embedding_id = ai_tasks.memory_vector_id(story.id, mid)
            if i == 3:
                asyncio.run(ai_tasks.upsert_memory_embedding(
                    story.id, mid, "Outdated", [1.0] + [0.0] * 1535))
        db.commit()
        assert memory_index.reconcile(db) == 2
        assert memory_index.reconcile(db) == 0
        assert [bool(m.embedding_job) for m in db.query(Memory).order_by(Memory.id)] == [True, False, False, True]


def test_photo_acceptance_and_error(client, memorial, db_session, monkeypatch):
    monkeypatch.setattr(settings, "USE_HEYGEN", True)
    photo = Media(memorial_id=memorial["id"], media_type=MediaType.PHOTO,
                  file_name="test.jpg", file_path="test.jpg")
    db_session.add(photo)
    db_session.commit()
    fake = AsyncMock(side_effect=[{}, {"data": {"video_id": "verified-provider-id"}}])
    monkeypatch.setattr(ai_tasks, "animate_photo_heygen", fake)
    for code in (503, 200):
        result = client.post("/api/v1/ai/photo/animate", json={"media_id": photo.id})
        assert result.status_code == code
        if code == 503:
            assert not db_session.query(UserUsage).count()
    assert result.json()["task_id"] == "verified-provider-id"
    assert db_session.query(UserUsage).one().animations == 1
    assert photo.media_type == MediaType.PHOTO


def test_intro_per_user_across_logins(auth_client, second_user_headers):
    url = "/api/v1/auth/me"
    assert auth_client.get(url).json()["intro_seen"] is False
    for _ in range(2):
        assert auth_client.post(url + "/intro-seen").json() == {"intro_seen": True}
    assert auth_client.get(url).json()["intro_seen"] is True
    assert auth_client.get(url, headers=second_user_headers).json()["intro_seen"] is False
