from datetime import datetime
from unittest.mock import AsyncMock
from app.models import Media, MediaType, Memorial
from app.api.media import signed_media_url


def test_readiness_failure_is_generic(client, monkeypatch):
    def offline():
        raise RuntimeError("private connection string")
    monkeypatch.setattr("app.db.SessionLocal", offline)
    response = client.get("/api/v1/ready/")
    assert response.status_code == 503
    assert response.json() == {"status": "unavailable"}
    assert client.get("/api/v1/health/").status_code == 200


def test_profile_voice_without_stories(auth_client, memorial, monkeypatch, tmp_path):
    import app.api.ai as ai
    monkeypatch.chdir(tmp_path)
    (tmp_path / "uploads").mkdir()
    monkeypatch.setattr(ai.settings, "TTS_PROVIDER", "fish_audio")
    monkeypatch.setattr(ai.settings, "FISH_AUDIO_API_KEY", "test-key")
    monkeypatch.setattr(ai.settings, "USE_S3", False)
    speech = AsyncMock(return_value=b"test-audio")
    monkeypatch.setattr(ai, "generate_speech", speech)
    response = auth_client.post("/api/v1/ai/avatar/chat", json={
        "memorial_id": memorial["id"], "question": "Как тебя зовут?", "language": "ru", "include_audio": True})
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["answer"] == "Меня зовут Тест Тестович."
    assert data["audio_url"] and not data["suggest_memory"]
    assert speech.await_args.args[0] == data["answer"]


def test_guest_facts(auth_client, public_memorial, memorial, db_session, monkeypatch):
    monkeypatch.setattr("app.auth._get_dev_user", lambda db: None)
    auth_client.headers.pop("Authorization", None)
    person = db_session.get(Memorial, public_memorial["id"])
    person.birth_date = datetime(1950, 3, 5)
    db_session.commit()
    def ask(mid, audio=False):
        return auth_client.post("/api/v1/ai/avatar/chat?guest_id=offline-guest-123456", json={
            "memorial_id": mid, "question": "When were you born?", "language": "en", "include_audio": audio})
    assert ask(person.id).json()["answer"] == "Date of birth — 1950-03-05."
    assert ask(person.id, True).status_code == 403
    assert ask(memorial["id"]).status_code in (401, 403)


def test_private_media_ticket_is_scoped(auth_client, memorial, db_session, monkeypatch, tmp_path):
    path = tmp_path / "record.mp3"
    path.write_bytes(b"record")
    media = Media(memorial_id=memorial["id"], media_type=MediaType.AUDIO,
                  file_name=path.name, file_path=str(path))
    db_session.add(media)
    db_session.commit()
    url = f"/api/v1/media/{media.id}"
    assert auth_client.get(url).content == b"record"
    monkeypatch.setattr("app.auth._get_dev_user", lambda db: None)
    auth_client.headers.pop("Authorization", None)
    for endpoint in [url, url + "/info", url + "?thumbnail=small", f"/api/v1/media/avatar/{media.id}.jpg",
                     signed_media_url(url, "media:other")]:
        assert auth_client.get(endpoint).status_code in (401, 403)
    assert auth_client.get(signed_media_url(url, f"media:{media.id}")).content == b"record"


def test_embedding_management_requires_access(auth_client, memorial, second_user_headers, monkeypatch):
    monkeypatch.setattr("app.auth._get_dev_user", lambda db: None)
    url = f"/api/v1/embeddings/memorials/{memorial['id']}"
    assert auth_client.get(url + "/status").status_code == 200
    assert auth_client.post(url + "/recreate-all", headers=second_user_headers).status_code == 403
    auth_client.headers.pop("Authorization", None)
    assert auth_client.get(url + "/status").status_code == 401
