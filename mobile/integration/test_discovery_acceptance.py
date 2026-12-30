"""acceptance criteria for public-only discovery, using isolated API fixtures.

Run from mobile with python -m pytest integration/test_discovery_acceptance.py -q.
"""
import pytest


@pytest.fixture
def directory(auth_client, second_user_headers):
    person = dict(name="Луговая Лада", birth_date="1950-01-02",
                  death_date="2020-06-07", birth_city="Орёл")
    response = auth_client.post("/api/v1/memorials/", json={
        **person, "maiden_name": "Вьюгина",
        "birth_date": person["birth_date"] + "T00:00:00",
        "death_date": person["death_date"] + "T00:00:00",
    })
    assert response.status_code == 201
    mid = response.json()["id"]
    page = f"/api/v1/memorials/{mid}"

    def configure(public, listed):
        return auth_client.put(f"/api/v1/kin/{mid}/privacy", json={
            "is_public": public, "listed": listed, "town": person["birth_city"],
            "allow_access": True, "allow_memories": False, "allow_family": False,
        })

    def verify(public, searchable):
        visitor = second_user_headers
        read = auth_client.get(page, headers=visitor)
        assert read.status_code == (200 if public else 403)
        queries = {
            "name": auth_client.get("/api/v1/kin/search", params={"q": "Луговая"}, headers=visitor),
            "previous surname": auth_client.get("/api/v1/kin/search", headers=visitor,
                                                params={"q": "Вьюгина", "town": "Орел"}),
            "creation": auth_client.post("/api/v1/kin/matches", json=person, headers=visitor),
            "relative picker": auth_client.get("/api/v1/family/search", headers=visitor,
                                                params={"q": "Луговая"}),
        }
        assert all(r.status_code == 200 for r in queries.values())
        actual = {name: [item["id"] for item in r.json()] for name, r in queries.items()}
        assert actual == {name: [mid] if searchable else [] for name in queries}

    return page, configure, verify


@pytest.mark.parametrize("public,listed", [(True, True), (True, False), (False, False)])
def test_search_and_direct_read_are_separate(directory, public, listed):
    _, configure, verify = directory
    assert configure(public, listed).status_code == 200
    verify(public, listed)


def test_closing_via_older_client_removes_previous_listing(auth_client, directory):
    page, configure, verify = directory
    assert configure(True, True).status_code == 200
    verify(True, True)
    assert auth_client.patch(page, json={"is_public": False}).status_code == 200
    verify(False, False)


def test_private_listing_does_not_expose_a_card(directory):
    _, configure, verify = directory
    # A new API may refuse this combination or normalize it to unlisted.
    assert configure(False, True).status_code in (200, 422)
    verify(False, False)


def test_private_link_allows_request_without_listing(auth_client, second_user_headers, directory):
    page, configure, verify = directory
    assert configure(False, False).status_code == 200
    result = auth_client.post(page + "/access/request", headers=second_user_headers,
                              json={"requested_role": "viewer"})
    assert result.status_code == 201
    receipts = auth_client.get("/api/v1/kin/center", headers=second_user_headers).json()
    assert len(receipts) == 1 and not receipts[0]["incoming"] and receipts[0]["kind"] == "access"
    assert "Луговая" not in str(receipts)
    assert auth_client.get("/api/v1/kin/center").json()[0]["incoming"]
    verify(False, False)


def test_stale_privacy_rows_do_not_republish_closed_pages(auth_client, db_session, directory):
    from app.models import Memorial
    page, configure, verify = directory
    mid = int(page.split("/")[-1])
    assert configure(True, True).status_code == 200
    db_session.get(Memorial, mid).is_public = False
    db_session.commit()
    verify(False, False)
    assert not auth_client.get(f"/api/v1/kin/{mid}/privacy").json()["listed"]
    own = "/api/v1/kin/search?q=Вьюгина"
    assert auth_client.get(own).json()[0]["id"] == mid
    assert auth_client.get(own+"&public_only=true").json() == []
