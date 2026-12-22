"""One private page, two authenticated clients and no live services."""
from fastapi.testclient import TestClient


def test_native_scene_patch_preserves_web_appearance(auth_client, auth_headers, second_user_headers):
    from app.main import app

    native = TestClient(app, headers=auth_headers)
    page = auth_client.post("/api/v1/memorials/", json={"name": "Проверка оформления", "is_public": False})
    assert page.status_code == 201
    url = f"/api/v1/memorials/{page.json()['id']}"
    look = {"theme": "portrait", "quote": "Память", "candle": "lantern", "flower_type": "roses"}
    assert auth_client.patch(url, json={"appearance_settings": look}).is_success
    assert native.patch(url + "/scene", json={"scene": "winter"}, headers=second_user_headers).status_code in (403, 404)
    assert native.patch(url + "/scene", json={"scene": "missing"}).status_code == 422
    for scene in ["garden", "light", None]:
        saved = native.patch(url + "/scene", json={"scene": scene})
        assert saved.is_success, saved.text
        actual = auth_client.get(url).json()["appearance_settings"]
        assert actual.get("scene") == scene
        assert all(actual[key] == value for key, value in look.items())
