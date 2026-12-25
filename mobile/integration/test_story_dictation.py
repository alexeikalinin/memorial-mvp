"""M4A dictation contract on an isolated database, without a live speech service."""
from types import SimpleNamespace
from unittest.mock import AsyncMock

import openai

from app.config import settings


def test_native_dictation_edit_and_publish(auth_client, second_user_headers, monkeypatch):
    mid = auth_client.post("/api/v1/memorials/", json={"name": "Проверка диктовки"}).json()["id"]
    base = f"/api/v1/memorials/{mid}"
    # Only an ISO-BMFF signature is needed for the draft format check.
    sample = b"\x00\x00\x00\x18ftypM4A " + bytes(12)
    recording = ("recording-test.m4a", sample, "audio/mp4")
    draft = auth_client.put(base + "/draft", files={"audio": recording}).json()
    assert draft["file_name"] == "voice.mp4"
    assert not draft["transcribed"]

    recognize = AsyncMock(return_value=SimpleNamespace(text="Летом мы гуляли."))
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "synthetic-only")
    monkeypatch.setattr(openai, "AsyncOpenAI", lambda **kw: SimpleNamespace(
        audio=SimpleNamespace(transcriptions=SimpleNamespace(create=recognize))))
    request = dict(data={"memorial_id": mid, "language": "ru"}, files={"audio_file": recording})
    endpoint = "/api/v1/ai/transcribe"
    assert auth_client.post(endpoint, headers=second_user_headers, **request).status_code == 403
    result = auth_client.post(endpoint, **request)
    assert result.status_code == 200, result.text
    recognize.assert_awaited_once_with(model="whisper-1", file=("recording.m4a", sample), language="ru")
    corrected = result.json()["text"].replace("гуляли", "гуляли в парке")
    updated = auth_client.put(base + "/draft", data={
        "revision": draft["revision"], "content": corrected, "transcribed": "true",
    }).json()
    assert updated["transcribed"]
    saved = auth_client.post(base + "/memories", json={
        "content": corrected, "draft_revision": updated["revision"],
    })
    assert saved.status_code == 201, saved.text
    assert saved.json()["content"] == "Летом мы гуляли в парке."
    assert saved.json()["has_original"]
    assert auth_client.get(base + "/draft").json() is None
    original = base + f"/memories/{saved.json()['id']}/original"
    assert auth_client.get(original).content == sample
    assert auth_client.get(original, headers=second_user_headers).status_code == 403
