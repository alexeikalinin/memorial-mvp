"""Two independent accounts, no external services."""
import pytest


@pytest.fixture
def pair(client, auth_headers, second_user_headers, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "INVESTOR_DEMO_MODE", False)
    monkeypatch.setattr(settings, "DEBUG", False)

    def as_user(headers):
        def call(method, path, data=None, status=200):
            res = client.request(method, "/api/v1/" + path, headers=headers, json=data)
            assert res.status_code == status, res.text
            return res.json() if res.content else None
        return call

    visitor, owner = map(as_user, (auth_headers, second_user_headers))
    person = dict(name="Анна Соколова", birth_city="Орёл", birth_date="1945-01-01", death_date="2021-01-01")
    mid = owner("POST", "memorials/", dict(person, birth_date="1945-01-01T00:00:00", death_date="2021-01-01T00:00:00"), 201)["id"]
    return visitor, owner, mid, person


def test_match_and_visibility(pair):
    v, o, mid, data = pair
    path = f"kin/{mid}/settings"
    assert o("GET", path)["town"] == "Орёл"
    assert not v("POST", "kin/matches", data)
    v("POST", f"memorials/{mid}/access/request", {"requested_role":"viewer"}, 404)
    for mode in ("public", "search", "code", "private"):
        o("PUT", path, dict(mode=mode, town="Орёл"))
        visible = mode == "public"
        assert bool(v("GET", "kin/search?q=Соколова")) == visible
        assert bool(v("GET", "family/search?q=Соколова")) == (mode == "public")
        results = v("POST", "kin/matches", dict(data, name="СОКОЛОВА  Анна", birth_city="орел"))
        assert bool(results) == visible
        if visible:
            assert results[0]["id"] == mid and "birth_date" not in results[0]
            for k, value in dict(name="Анна", birth_city="Москва", birth_date="1945-02-01", death_date="2021-01-02").items():
                assert not v("POST", "kin/matches", {**data, k:value})
    o("PATCH", f"memorials/{mid}", dict(is_public=True))
    assert o("GET",path)["town"] == "Орёл"


def test_years_and_consent(pair):
    v, o, mid, data = pair
    o("PUT", f"kin/{mid}/settings", dict(mode="public",town="Орёл"))
    path="kin/search?q=анна&town=орел"
    for kind, year in (("birth",1945),("death",2021)):
        for delta in (-6,-5,0,5,6):
            query = f"{path}&{kind}_year={year+delta}"
            assert bool(v("GET",query)) == (delta == 0)
            assert bool(v("GET",query+f"&{kind}_approx=true")) == (abs(delta) <= 5)
    assert not v("GET",path+"&birth_year=1945&death_year=2020")
    assert v("GET",path+"&birth_year=1945&death_year=2020&death_approx=true")
    source = v("POST","memorials/",dict(name="Вторая страница"),201)["id"]
    body = dict(source_id=source,target_id=mid,relationship_type="sibling",message="   ")
    v("POST","kin/requests",body,422)
    rid = v("POST","kin/requests",dict(body,message="Наши родители были родными"),201)["id"]
    o("POST",f"kin/requests/{rid}/respond",dict(link=True))
    o("PUT", f"kin/{mid}/settings", dict(mode="private"))
    v("GET",f"memorials/{mid}",status=403)


def test_moderation(pair, monkeypatch):
    v, o, mid, _ = pair
    path=f"kin/{mid}/memory"
    stories=f"memorials/{mid}/memories"
    story=dict(content="История школьного друга")
    v("POST",path,story,404)
    o("PUT", f"kin/{mid}/settings", dict(mode="public",town="Орёл"))
    v("POST",path,dict(content=" "),422)
    v("POST",path,story,201)
    v("POST",path,story,409)
    v("GET",stories+"/pending",status=403)
    assert not o("GET",stories)
    item, = o("GET",stories+"/pending")
    assert item["contributor_name"] and item["status"]=="pending"
    action = stories+f"/{item['id']}/approve"
    v("POST",action,status=403)
    from app.workers.worker import create_memory_embedding_task
    monkeypatch.setattr(create_memory_embedding_task,"delay",lambda **kw: None)
    o("POST",action)
    assert o("GET",stories)[0]["content"] == story["content"]
    o("PUT", f"kin/{mid}/settings", dict(mode="private"))
    v("GET",f"memorials/{mid}",status=403)
    o("PUT", f"kin/{mid}/settings", dict(mode="public"))
    v("POST",path,dict(content="Вторая история"),201)
    other, = o("GET",stories+"/pending")
    o("POST",stories+f"/{other['id']}/reject",status=204)
    assert not o("GET",stories+"/pending")
