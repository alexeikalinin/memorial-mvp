"""acceptance test for using a relative's story with or without a local story.

The shared test API and its permission checks are real. No external model or
vector store is used. See docs/QA_2026-12-30.md for the live comparison.
"""
from unittest.mock import AsyncMock

import pytest


@pytest.mark.parametrize("index_available", [True, False])
@pytest.mark.parametrize(
    "local_story, family_enabled, parent_chat, expected",
    [
        pytest.param(True, True, True, "found", id="both-have-stories"),
        pytest.param(False, True, True, "found", id="only-parent-has-story"),
        pytest.param(True, True, False, "hidden", id="parent-chat-disabled"),
        pytest.param(True, False, True, "forbidden", id="family-disabled"),
    ],
)
def test_family_story_visibility(
    auth_client, monkeypatch, index_available, local_story, family_enabled, parent_chat, expected,
):
    from app.api import ai
    from app.services import ai_tasks

    def create(path, **body):
        result = auth_client.post("/api/v1/" + path, json=body)
        assert result.status_code == 201
        return result.json()["id"]

    def visibility(mid, chat, family):
        result = auth_client.put(f"/api/v1/kin/{mid}/privacy", json={
            "is_public": False, "listed": False, "town": "",
            "allow_access": False, "allow_family": False, "allow_memories": False,
            "allow_chat": chat, "allow_family_context": family,
        })
        assert result.status_code == 200

    embed = AsyncMock(return_value=[0.1] * 1536)
    monkeypatch.setattr(ai_tasks, "get_embedding", embed)
    monkeypatch.setattr(ai, "get_embedding", embed)
    monkeypatch.setattr(ai_tasks, "upsert_memory_embedding", AsyncMock(side_effect=["parent", "child"]))
    child = create("memorials/", name="Иван Примеров")
    parent = create("memorials/", name="Игорь Примеров")
    create(f"family/memorials/{child}/relationships", related_memorial_id=parent, relationship_type="parent")
    visibility(child, True, family_enabled)
    visibility(parent, parent_chat, False)
    fact = "Моя мастерская называлась «Медовый клён»."
    story = create(f"memorials/{parent}/memories", title="Мастерская", content=fact)
    if local_story:
        create(f"memorials/{child}/memories", title="Лето", content="Летом мы плавали на лодке.")

    # Even a stale vector hit must be checked against the current permissions.
    search = AsyncMock(return_value=[{"memory_id": story, "score": 0.9}] if index_available else [])
    monkeypatch.setattr(ai, "search_similar_memories", search)

    async def answer(*, context_chunks, **kwargs):
        if any(fact in chunk["text"] for chunk in context_chunks):
            assert any("Игорь Примеров" in chunk["text"] and chunk["source_memorial_id"] == parent for chunk in context_chunks)
            return "Медовый клён", [f"memory_{story}"]
        return "Не знаю", []

    monkeypatch.setattr(ai, "generate_rag_response", answer)
    response = auth_client.post("/api/v1/ai/avatar/chat", json={
        "question": "Как называлась мастерская твоего отца Игоря?",
        "memorial_id": child, "include_family_memories": True, "language": "ru",
    })
    if expected == "forbidden":
        assert response.status_code == 403
        search.assert_not_awaited()
        return
    assert response.status_code == 200
    data = response.json()
    if expected == "found":
        assert data["answer"] == "Медовый клён"
        assert data["sources"] == [f"Воспоминание #{story}: Мастерская"]
    else:
        assert "Медовый клён" not in data["answer"]
        assert data["sources"] == []
    assert (parent in search.await_args.kwargs["memorial_ids"]) == parent_chat
