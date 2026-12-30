import pytest


@pytest.fixture
def families(client, auth_headers, second_user_headers):
    def call(headers):
        def request(method, path, data=None, status=200):
            r = client.request(method, "/api/v1/"+path, headers=headers, json=data)
            assert r.status_code == status, r.text
            return r.json() if r.content else None
        return request
    a,b = map(call, (auth_headers, second_user_headers))
    def create(account, name):
        return account("POST","memorials/",dict(name=name,maiden_name="Ёлкина",birth_date="1960-01-01T00:00:00",
            death_date="2020-02-02T00:00:00",description="PRIVATE",is_public=False),201)["id"]
    return a,b,create(a,"Первый Семья"),create(b,"Второй Семья")


def test_directory_and_link(families):
    a,b,x,y = families
    path = f"kin/{y}/settings"
    query = "kin/search?q=елкина второй&year=1960&town=орёл"
    assert not a("GET",query)
    a("GET",path,status=404)
    b("PUT",path,dict(mode="search",town="Орёл"))
    assert not a("GET",query)
    b("PUT",path,dict(mode="public",town="Орёл"))
    results = a("GET",query)
    assert [r["id"] for r in results]==[y] and "PRIVATE" not in str(results)
    assert not a("GET",query.replace("1960","1990"))
    body=dict(source_id=x,target_id=y,relationship_type="sibling",role="viewer",message="Проверка")
    rid=a("POST","kin/requests",body,201)["id"]
    a("POST","kin/requests",body,409)
    assert b("GET","kin/requests")[0]["incoming"]
    path=f"kin/requests/{rid}"
    a("POST",path+"/respond",dict(link=True),404)
    b("POST",path+"/respond",dict(role="editor"),422)
    b("POST",path+"/respond",dict(link=True))
    b("POST",path+"/respond",dict(link=True),409)
    b("PUT",f"kin/{y}/settings",dict(mode="private"))
    for who,own,other in ((a,x,y),(b,y,x)):
        graph=who("GET",f"family/memorials/{own}/full-tree")
        leaf=next(n for n in graph["nodes"] if n["memorial_id"]==other)
        assert leaf["restricted"] and not leaf["birth_year"] and not leaf["cover_photo_id"]
        who("GET",f"memorials/{other}",status=403)
    b("DELETE",path,status=204)
    assert len(a("GET",f"family/memorials/{x}/full-tree")["nodes"])==1


def test_code_and_access(families):
    a,b,x,y=families
    path=f"kin/{y}/settings"
    code=b("PUT",path,dict(mode="code"))
    assert code["qr"].startswith("data:image/png")
    assert not a("GET","kin/search?q=Второй")
    assert a("POST","kin/resolve",dict(code=code["link"]))[0]["id"]==y
    body=dict(target_id=y,role="editor")
    a("POST","kin/requests",body,404)
    body["code"]=code["code"]
    rid=a("POST","kin/requests",body,201)["id"]
    new=b("PUT",path,dict(mode="code",rotate=True))
    assert not a("POST","kin/resolve",dict(code=code["code"]))
    b("POST",f"kin/requests/{rid}/respond",dict(role="editor"),409)
    body["code"]=new["code"]
    rid=a("POST","kin/requests",body,201)["id"]
    a("DELETE",f"kin/requests/{rid}",status=204)
    rid=a("POST","kin/requests",body,201)["id"]
    b("POST",f"kin/requests/{rid}/respond",dict(block=True))
    a("POST","kin/requests",body,404)
    b("POST",f"kin/requests/{rid}/unblock",{})
    rid=a("POST","kin/requests",body,201)["id"]
    b("POST",f"kin/requests/{rid}/respond",dict(role="viewer"))
    assert a("GET",f"memorials/{y}")["current_user_role"]=="viewer"
    assert len(a("GET",f"family/memorials/{x}/full-tree")["nodes"])==1
    assert a("GET","kin/requests")[0]["target"]["name"] == "Второй Семья"
    uid=a("GET","auth/me")["id"]
    b("DELETE",f"memorials/{y}/access/{uid}",status=204)
    a("GET",f"memorials/{y}",status=403)
    for endpoint in ("kin/requests","kin/center","hub/notifications"):
        assert "Второй Семья" not in str(a("GET",endpoint))
    assert b("GET","kin/requests")[0]["target"]["name"] == "Второй Семья"


def test_follow_up_after_private_link_and_legacy_routes(families):
    a,b,x,y=families
    code=b("PUT",f"kin/{y}/settings",dict(mode="code"))["code"]
    a("POST",f"memorials/{y}/access/request",dict(requested_role="viewer"),404)
    body=dict(source_id=x,target_id=y,relationship_type="parent",message="Семейная история",code=code)
    rid=a("POST","kin/requests",body,201)["id"]
    b("POST",f"kin/requests/{rid}/respond",dict(link=True))
    b("PUT",f"kin/{y}/settings",dict(mode="private"))
    assert not a("POST","kin/resolve",dict(code=code))
    graph=a("GET",f"family/memorials/{x}/full-tree")
    assert next(n for n in graph["nodes"] if n["memorial_id"]==y)["generation"]==-1
    rid2=a("POST","kin/requests",dict(target_id=y,role="editor"),201)["id"]
    b("POST",f"kin/requests/{rid2}/respond",dict(role="editor"))
    assert a("GET",f"memorials/{y}")["current_user_role"]=="editor"
    a("PATCH",f"memorials/{y}",dict(is_public=True),403)
    a("DELETE",f"kin/requests/{rid}",status=204)
    assert a("GET",f"memorials/{y}")["current_user_role"]=="editor"
    assert len(a("GET",f"family/memorials/{x}/full-tree")["nodes"])==1


def test_unlisted_and_public(families):
    a,b,x,y=families
    b("PATCH",f"memorials/{y}",dict(death_date=None))
    b("PUT",f"kin/{y}/settings",dict(mode="search"),422)
    assert not a("GET","kin/search?q=вторая")
    b("PATCH",f"memorials/{y}",dict(death_date="2020-01-01T00:00:00"))
    b("PUT",f"kin/{y}/settings",dict(mode="public"))
    assert a("GET",f"memorials/{y}")["is_public"]
    assert len(a("GET","kin/search?q=второй"))==1
    b("PUT",f"kin/{y}/settings",dict(mode="private"))
    assert not a("GET","kin/search?q=второй")
    a("GET",f"memorials/{y}",status=403)


def test_exact_duplicates_and_moderated_contribution(families):
    a, b, _, y = families
    match = dict(name="Семья Второй", birth_date="1960-01-01", death_date="2020-02-02", birth_city="Орёл")
    settings = f"kin/{y}/settings"
    b("PUT", settings, dict(mode="private", town="Орел"))
    assert not a("POST", "kin/matches", match)
    a("POST", f"kin/{y}/memory", dict(content="Праздник"), 404)
    b("PUT", settings, dict(mode="public", town="Орел"))
    assert [item["id"] for item in a("POST", "kin/matches", match)] == [y]
    assert not a("POST", "kin/matches", {**match, "death_date": "2020-02-03"})
    assert not a("POST", "kin/matches", {**match, "birth_city": "Омск"})
    query = "kin/search?q=второй&birth_year=1955&birth_approx=true&death_year=2025&death_approx=true"
    assert [item["id"] for item in a("GET", query)] == [y]
    assert not a("GET", query.replace("1955", "1954"))
    assert not a("GET", query.replace("2025", "2026"))
    assert not a("GET", query.replace("true", "false"))
    a("POST", f"kin/{y}/memory", dict(content="Праздник"), 201)
    path = f"memorials/{y}/memories"
    a("GET", path + "/pending", status=403)
    queue = b("GET", path + "/pending")
    assert len(queue) == 1 and queue[0]["content"] == "Праздник"
    b("POST", path + f"/{queue[0]['id']}/approve")
    assert not b("GET", path + "/pending")
    b("PUT", settings, dict(mode="private"))
    a("GET", f"memorials/{y}", status=403)
