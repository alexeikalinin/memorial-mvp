"""media transport checks. The bytes are synthetic, not a decoder test."""
import pytest


@pytest.mark.parametrize("kind", ["generated-mp3", "uploaded-wav", "uploaded-mp4"])
def test_player_can_read_a_range(kind, auth_client, db_session, tmp_path, monkeypatch):
    from app.models import Media, MediaType
    from app.services.generated_audio import generated_audio_dir

    content = bytes(range(256)) * 8
    if kind == "generated-mp3":
        monkeypatch.setenv("RAILWAY_VOLUME_MOUNT_PATH", str(tmp_path))
        target = generated_audio_dir()
        target.mkdir()
        path = target / "chat_test.mp3"
        url = f"/api/v1/media/audio/{path.name}"
        mime = "audio/mpeg"
    else:
        page = auth_client.post("/api/v1/memorials/", json={"name": "Иван Примеров"})
        assert page.status_code == 201
        is_video = kind == "uploaded-mp4"
        path = tmp_path / ("test.mp4" if is_video else "test.wav")
        mime = "video/mp4" if is_video else "audio/wav"
        media = Media(memorial_id=page.json()["id"], file_path=str(path), file_name=path.name,
                      file_size=len(content), mime_type=mime,
                      media_type=MediaType.VIDEO if is_video else MediaType.AUDIO)
        db_session.add(media)
        db_session.commit()
        url = f"/api/v1/media/{media.id}"
    path.write_bytes(content)
    full = auth_client.get(url)
    assert full.status_code == 200 and full.content == content
    assert full.headers["content-type"] == mime
    for spec, first, last in [("0-1", 0, 1), ("1024-", 1024, 2047), ("-8", 2040, 2047)]:
        response = auth_client.get(url, headers={"Range": f"bytes={spec}"})
        assert response.status_code == 206, (kind, spec, len(response.content))
        assert response.headers["accept-ranges"] == "bytes"
        assert response.headers["content-range"] == f"bytes {first}-{last}/{len(content)}"
        assert response.content == content[first:last + 1]
    invalid = auth_client.get(url, headers={"Range": f"bytes={len(content)}-"})
    assert invalid.status_code == 416
    assert invalid.headers["content-range"] == f"bytes */{len(content)}"
