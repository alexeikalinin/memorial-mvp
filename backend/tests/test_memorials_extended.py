"""
Расширенный CRUD для мемориалов: list, update, delete.
"""


def test_list_memorials_empty(auth_client):
    response = auth_client.get("/api/v1/memorials/")
    assert response.status_code == 200
    assert response.json() == []


def test_list_memorials_with_data(auth_client, memorial):
    response = auth_client.get("/api/v1/memorials/")
    assert response.status_code == 200
    data = response.json()
    assert len(data) == 1
    item = data[0]
    assert item["id"] == memorial["id"]
    assert item["name"] == memorial["name"]
    assert item["current_user_role"] == "owner"
    assert "memories_count" in item
    assert "media_count" in item
    assert "cover_photo_id" in item
    assert item.get("is_demo_seed") is False


def test_update_memorial(auth_client, memorial):
    mid = memorial["id"]
    response = auth_client.patch(
        f"/api/v1/memorials/{mid}",
        json={"name": "Обновлённое имя", "description": "Новое описание"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["name"] == "Обновлённое имя"
    assert data["description"] == "Новое описание"


def test_delete_memorial(auth_client, memorial):
    mid = memorial["id"]

    delete_response = auth_client.delete(f"/api/v1/memorials/{mid}")
    assert delete_response.status_code == 204

    get_response = auth_client.get(f"/api/v1/memorials/{mid}")
    assert get_response.status_code == 404


def test_album_distinguishes_public_visibility_and_granted_access(
    auth_client, memorial, public_memorial, second_user_headers,
):
    path = "/api/v1/memorials/"

    def roles():
        res = auth_client.get(path, headers=second_user_headers)
        assert res.status_code == 200
        return {item["id"]: item["current_user_role"] for item in res.json()}

    assert roles() == {public_memorial["id"]: None}
    grant = auth_client.post(
        f"{path}{memorial['id']}/access",
        json={"email": "other@example.com", "role": "viewer"},
    )
    assert grant.status_code == 201
    assert roles() == {public_memorial["id"]: None, memorial["id"]: "viewer"}


def test_directory_hides_demo_seed_but_not_real_namesake(auth_client, db_session, memorial):
    from app.models import Memorial, User
    from en_memorials_manifest import EXPECTED_EN_NAMES
    name = sorted(EXPECTED_EN_NAMES)[0]
    real = db_session.get(Memorial, memorial["id"])
    real.name, real.language = name, "en"
    owner = db_session.get(User, real.owner_id)
    owner.is_admin = True
    demo = User(email="demo-directory@example.com", username="demodirectory", is_demo=True,
                hashed_password="unused", is_active=True)
    db_session.add(demo)
    db_session.flush()
    db_session.add(Memorial(name=name, language="en", owner_id=demo.id, is_public=False))
    db_session.commit()
    data = auth_client.get("/api/v1/memorials/").json()
    assert [(row["id"], row["is_demo_seed"]) for row in data] == [(real.id, False)]
