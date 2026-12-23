"""Private cards stay separate from memorial pages until an explicit conversion."""
from fastapi.testclient import TestClient


def test_private_cards_search_branches_consent_and_conversion(auth_client, second_user_headers, monkeypatch):
    from app.main import app
    from app.api import relative_cards

    other = TestClient(app, headers=second_user_headers)
    family = "/api/v1/family"
    root = auth_client.post("/api/v1/memorials/", json={"name": "Корень"}).json()["id"]
    url = f"{family}/memorials/{root}"
    assert auth_client.post(f"/api/v1/memorials/{root}/access",
                            json={"email": "other@example.com", "role": "viewer"}).status_code == 201
    living = dict(name="Алёна", birth_date="1984-05-01", is_living=True, relationship_type="child")
    assert auth_client.post(url + "/cards", json=living).status_code == 422
    assert other.post(url + "/cards", json={**living, "consent": True}).status_code == 403
    added = auth_client.post(url + "/cards", json={**living, "consent": True})
    assert added.status_code == 201, added.text
    child = added.json()["memorial_id"]
    assert child < 0 and not added.json()["can_convert"]
    assert auth_client.post(f"{family}/cards/{-child}/convert").status_code == 409
    grandchild = auth_client.post(f"{family}/memorials/{child}/cards", json={
        "name": "Миша", "is_living": False, "relationship_type": "child",
    }).json()["memorial_id"]
    query = "/full-tree?branch=true&max_depth=1&cards=true"
    first = auth_client.get(url + query).json()["nodes"]
    assert {node["memorial_id"] for node in first} == {root, child}
    assert [node["memorial_id"] for node in auth_client.get(url + "/tree-search?q=Миша").json()] == [grandchild]
    assert other.get(url + "/tree-search?q=Миша").json() == []
    assert other.get(f"{family}/memorials/{child}" + query).status_code == 404
    assert auth_client.patch(f"{family}/cards/{-child}", json={"name": "Алёна Т."}).json()["birth_date"] == "1984-05-01"
    assert auth_client.get(url + "/tree-search?q=Алена").json()[0]["name"] == "Алёна Т."
    monkeypatch.setattr(relative_cards, "check_memorial_limit", lambda *args: None)
    converted = auth_client.post(f"{family}/cards/{-grandchild}/convert")
    assert converted.status_code == 201, converted.text
    page = converted.json()["memorial_id"]
    assert page > 0
    assert {node["memorial_id"] for node in auth_client.get(f"{family}/memorials/{child}" + query).json()["nodes"]} == {root, child, page}


def test_first_steps_choose_only_a_photo_from_this_memorial(auth_client):
    from io import BytesIO
    from PIL import Image

    base = "/api/v1/memorials/"
    pages = [auth_client.post(base, json={"name": name}).json()["id"] for name in ("Тест", "Другая страница")]
    image = BytesIO()
    Image.new("RGB", (240, 240), "brown").save(image, format="PNG")
    upload = auth_client.post(f"{base}{pages[0]}/media/upload",
                              files={"file": ("sample.png", image.getvalue(), "image/png")})
    assert upload.status_code == 201
    body = {"media_id": upload.json()["id"]}
    assert auth_client.patch(f"{base}{pages[1]}/cover", json=body).status_code == 404
    assert auth_client.patch(f"{base}{pages[0]}/cover", json=body).status_code == 200
    assert auth_client.get(f"{base}{pages[0]}").json()["cover_photo_id"] == body["media_id"]
