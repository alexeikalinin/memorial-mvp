import pytest
from app import models as m
from app.services import account_erasure as erasure


@pytest.fixture
def accounts(client, auth_headers, second_user_headers, monkeypatch, db_session):
    from app.config import settings
    monkeypatch.setattr(settings, "DEBUG", False)
    monkeypatch.setattr(settings, "INVESTOR_DEMO_MODE", False)
    monkeypatch.setattr(settings, "USE_S3", False)
    monkeypatch.setattr(settings, "PUBLIC_FRONTEND_URL", "https://vspomin.ai")
    async def clean(job_id):
        await erasure.drain(db_session,job_id)
    monkeypatch.setattr(erasure, "run_cleanup", clean)
    def as_user(headers):
        def send(method, path, data=None, status=200):
            resp=client.request(method,"/api/v1/"+path,headers=headers,json=data)
            assert resp.status_code==status,resp.text[:300]
            return resp.json() if resp.content else None
        return send
    a,b=map(as_user,(auth_headers,second_user_headers))
    def create(call, name):
        return call("POST","memorials/",dict(name=name,death_date="2022-01-01T00:00:00",birth_city="Минск"),201)["id"]
    return a,b,create(a,"Альфа"),create(b,"Бета")


def test_privacy_and_center(accounts):
    a,b,x,y=accounts
    path=f"kin/{x}/privacy"
    share=a("GET",f"kin/{x}/share")
    assert share["link"]==f"https://vspomin.ai/app/m/{x}" and share["qr"].startswith("data:image/png;")
    b("GET",path,status=404)
    b("GET",f"memorials/{x}",status=403)
    prefs=dict(is_public=True,listed=False,allow_access=False,allow_memories=False,allow_family=False,town="Минск")
    b("PUT",path,prefs,404)
    a("PUT",path,prefs)
    assert not b("GET","kin/search?q=альфа")
    assert all(r["id"]!=x for r in b("GET","memorials/"))
    assert not b("GET",f"memorials/{x}")["allow_memories"]
    b("POST",f"memorials/{x}/access/request",dict(requested_role="viewer"),404)
    b("POST",f"kin/{x}/memory",dict(content="hello"),404)
    b("POST","kin/requests",dict(target_id=x,role="viewer"),404)
    a("PUT",path,dict(prefs,listed=True,is_public=False,allow_memories=True))
    hit,=b("GET","kin/search?q=альфа")
    assert hit["allow_memories"] and not hit["allow_access"]
    kin=dict(source_id=y,target_id=x,relationship_type="sibling",message="Наши родители")
    b("POST","kin/requests",kin,404)
    b("POST",f"kin/{x}/memory",dict(content="В гостях"),201)
    a("PUT",path,dict(prefs,listed=True,is_public=False,allow_access=True,allow_family=True))
    b("POST",f"memorials/{x}/access/request",dict(requested_role="viewer",message="Друг"),201)
    b("POST","kin/requests",kin,201)
    items=a("GET","kin/center")
    assert {r["kind"] for r in items}=={"kin","access","memory"}
    assert all(r["incoming"] and r["mid"]==x for r in items)
    assert not any(i["incoming"] for i in b("GET","kin/center"))
    mid=next(r["id"] for r in items if r["kind"]=="memory")
    b("POST",f"memorials/{x}/memories/{mid}/reject",status=403)
    a("POST",f"memorials/{x}/memories/{mid}/reject",status=204)
    req=next(r["id"] for r in items if r["kind"]=="access")
    a("POST",f"memorials/{x}/access/requests/{req}/approve")
    assert b("GET",f"memorials/{x}")["current_user_role"]=="viewer"
    b("PATCH",f"memorials/{x}",dict(name="Change"),403)
    assert a("GET",f"kin/{x}/share")==share


def test_erase_only_me(accounts,db_session,tmp_path,monkeypatch):
    a,b,x,y=accounts
    monkeypatch.chdir(tmp_path)
    files=tmp_path/"uploads"
    files.mkdir()
    for mid in (x,y):
        target=files/f"{mid}.jpg"
        target.write_bytes(b"synthetic")
        db_session.add(m.Media(memorial_id=mid,file_path=str(target),file_name=target.name,media_type=m.MediaType.PHOTO))
    db_session.add(m.MemorialInvite(memorial_id=x,token="synthetic"))
    db_session.commit()
    me=a("GET","auth/me")
    data={"email":me["email"],"confirmation":"УДАЛИТЬ"}
    b("POST","auth/me/delete",data,422)
    a("POST","auth/me/delete",dict(data,confirmation=""),422)
    assert (files/f"{x}.jpg").exists()
    result=a("POST","auth/me/delete",data)
    assert result["memorial_ids"]==[x]
    assert not (files/f"{x}.jpg").exists()
    assert (files/f"{y}.jpg").exists()
    assert b("GET",f"memorials/{y}")["name"]=="Бета"
    a("GET","auth/me",status=401)
    assert not db_session.query(erasure.Cleanup).count()
    assert not db_session.query(m.MemorialInvite).count()


def test_center_transfer_and_delete_former_owner(accounts, db_session):
    a,b,x,y=accounts
    db_session.query(m.User).filter_by(email="other@example.com").one().email_verified=True
    story=m.Memory(memorial_id=x,content="Переносимая история")
    db_session.add(story)
    erasure.remember_author(db_session,story,a("GET","auth/me")["id"])
    db_session.commit()
    transfer=a("POST",f"memorials/{x}/ownership/transfer",dict(email="other@example.com",keep_editor=False),201)
    assert any(i["kind"]=="transfer" and i["mid"]==x for i in b("GET","kin/center"))
    b("POST",f"memorials/ownership/transfers/{transfer['id']}/respond",dict(decision="accept"))
    a("POST","auth/me/delete",dict(email="test@example.com",confirmation="УДАЛИТЬ"))
    assert b("GET",f"memorials/{x}")["current_user_role"]=="owner"
    assert b("GET",f"memorials/{x}/memories")[0]["content"]=="Переносимая история"


def test_cleanup_retry(accounts,db_session,monkeypatch):
    a,_,x,_=accounts
    monkeypatch.setattr(erasure.settings,"USE_S3",True)
    async def unavailable(task):
        return task[0]!="prefix"
    monkeypatch.setattr(erasure,"perform",unavailable)
    a("POST","auth/me/delete",dict(email="test@example.com",confirmation="УДАЛИТЬ"))
    pending=db_session.query(erasure.Cleanup).one()
    assert sorted(pending.tasks)==sorted([["prefix",f"memorials/{x}/"],["prefix",f"audio/chat_{x}_"]])


def test_account_hub(accounts):
    from datetime import datetime
    from zoneinfo import ZoneInfo
    a,b,x,y=accounts
    a("PUT",f"kin/{x}/privacy",dict(is_public=True,listed=True,allow_access=True,allow_memories=True,
                                   allow_family=True,allow_signs=False,allow_chat=False))
    assert not b("GET",f"memorials/{x}")["allow_chat"]
    b("PUT",f"hub/favorites/{x}")
    assert b("GET","hub/favorites")==[dict(id=x,name="Альфа")]
    assert not a("GET","hub/favorites")
    b("POST",f"kin/{x}/memory",dict(content="Наш день рождения"),201)
    item,=a("GET","hub/notifications")["items"]
    assert item["action"]=="review"
    b("POST","hub/read",dict(ids=[item["id"]]))
    assert a("GET","hub/notifications")["unread"]==1
    a("POST","hub/read",dict(ids=[item["id"]]))
    assert not a("GET","hub/notifications")["unread"]
    a("POST",f"memorials/{x}/memories/{item['ref']}/approve")
    assert b("GET","hub/notifications")["items"][0]["kind"]=="memory"
    birth=datetime.now(ZoneInfo("Europe/Minsk")).date().isoformat()
    b("PUT","hub/preferences",dict(birthday=birth,greeting_mid=x),422)
    a("PUT","hub/preferences",dict(birthday=birth,greeting_mid=x,updates=True))
    assert any("Наш день" in n["text"] for n in a("GET","hub/notifications")["items"])
    a("PUT",f"kin/{x}/privacy",dict(is_public=False,listed=False,allow_access=False,allow_memories=False,allow_family=False))
    assert not b("GET","hub/favorites")
    assert b("GET","hub/notifications")["items"][0]["action"]=="none"


def test_identity(accounts):
    a,b,x,y=accounts
    page=dict(name="Name",surname="Семья",given_name="Пример",birth_year_only=1901,death_year_only=1998)
    a("POST","memorials/",page,422)
    mid=a("POST","memorials/",dict(page,no_patronymic=True),201)["id"]
    result=a("GET",f"memorials/{mid}")
    assert result["name"]=="Семья Пример" and result["birth_year_only"]==1901
    b("GET",f"memorials/{mid}",status=403)
