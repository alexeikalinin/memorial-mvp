"""Access workflows using only the in-memory mobile test accounts."""
import pytest
from app.models import User


def test_access_review_and_role_changes(auth_client, second_user_headers):
    page = auth_client.post("/api/v1/memorials/", json={"name": "Закрытая страница", "is_public": False}).json()
    path = f"/api/v1/memorials/{page['id']}"
    access = path + "/access"
    assert auth_client.get(access, headers=second_user_headers).status_code == 403
    entry = auth_client.post(access, json={"email": "other@example.com", "role": "viewer"})
    assert entry.status_code == 201
    user = entry.json()["user_id"]
    assert auth_client.get(path, headers=second_user_headers).json()["current_user_role"] == "viewer"
    for decision in ("reject", "approve"):
        req = auth_client.post(access + "/request", headers=second_user_headers,
                               json={"requested_role": "editor", "message": "Добавлю историю"})
        assert req.status_code == 201
        assert auth_client.get(access + "/requests", headers=second_user_headers).status_code == 403
        pending, = auth_client.get(access + "/requests").json()
        assert pending["message"] == "Добавлю историю" and pending["user_id"] == user
        action = f"{access}/requests/{pending['id']}/{decision}"
        assert auth_client.post(action, headers=second_user_headers).status_code == 403
        assert auth_client.post(action).status_code == (204 if decision == "reject" else 200)
        assert not auth_client.get(access + "/requests").json()
        role = auth_client.get(path, headers=second_user_headers).json()["current_user_role"]
        assert role == ("viewer" if decision == "reject" else "editor")
    assert auth_client.patch(f"{access}/{user}", json={"role": "viewer"}).json()["role"] == "viewer"
    assert auth_client.delete(f"{access}/{user}").status_code == 204
    assert auth_client.get(path, headers=second_user_headers).status_code in (403, 404)
    assert not auth_client.get(path).json()["is_public"]


@pytest.mark.parametrize("keep", [True, False])
def test_transfer_requires_recipient_and_preserves_choice(auth_client, second_user_headers, db_session, keep):
    page = auth_client.post("/api/v1/memorials/", json={"name": "Передача страницы", "is_public": False}).json()
    path = f"/api/v1/memorials/{page['id']}"
    recipient = db_session.query(User).filter_by(email="other@example.com").one()
    recipient.email_verified = True
    db_session.commit()
    inbox = "/api/v1/memorials/ownership/transfers"
    for decision in ("cancel", "reject", "accept"):
        invitation = auth_client.post(path + "/ownership/transfer", json={"email": recipient.email, "keep_editor": keep})
        assert invitation.status_code == 201
        assert auth_client.get(path).json()["current_user_role"] == "owner"
        row = auth_client.get(inbox, headers=second_user_headers).json()[0]
        assert row["status"] == "pending" and row["keep_editor"] == keep
        action = f"{inbox}/{row['id']}/respond"
        assert auth_client.post(action, json={"decision": "accept"}).status_code == 403
        headers = {} if decision == "cancel" else second_user_headers
        assert auth_client.post(action, headers=headers, json={"decision": decision}).status_code == 200
        assert auth_client.post(action, headers=headers, json={"decision": decision}).status_code == 409
    assert auth_client.get(path, headers=second_user_headers).json()["current_user_role"] == "owner"
    assert auth_client.get(path + "/access").status_code == 403
    if keep:
        assert auth_client.get(path).json()["current_user_role"] == "editor"
    else:
        assert auth_client.get(path).status_code in (403, 404)
