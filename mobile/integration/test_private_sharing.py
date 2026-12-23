"""A contribution invitation must never make a family page public."""
from fastapi.testclient import TestClient


def test_private_add_only_invitation_does_not_publish_or_expose_memorial(auth_client, second_user_headers):
    from app.main import app

    guest = TestClient(app)
    other = TestClient(app, headers=second_user_headers)
    page = auth_client.post("/api/v1/memorials/", json={"name": "Закрытая семейная страница", "is_public": False}).json()
    path = f"/api/v1/memorials/{page['id']}"
    invites = f"/api/v1/invites/memorials/{page['id']}"
    permissions = {"add_memories": True, "chat": False, "view_media": False}
    body = {"permissions": permissions, "expires_days": 30}
    assert auth_client.post(path + "/access", json={"email": "other@example.com", "role": "viewer"}).status_code == 201
    assert other.get(invites + "/list").status_code == 403
    assert other.post(invites + "/create", json=body).status_code == 403
    invite = auth_client.post(invites + "/create", json=body)
    assert invite.status_code == 201
    token = invite.json()["token"]
    validate = f"/api/v1/invites/validate/{token}"
    assert guest.get(validate).json()["permissions"] == permissions
    assert auth_client.get(path).json()["is_public"] is False
    assert guest.get(path).status_code in (401, 403, 404)
    assert auth_client.delete(f"/api/v1/invites/{token}").status_code == 204
    assert guest.get(validate).status_code == 404
