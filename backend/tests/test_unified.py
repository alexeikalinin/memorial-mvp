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
    a("PUT",path,dict(prefs,listed=True,is_public=True,allow_memories=True))
    hit,=b("GET","kin/search?q=альфа")
    assert hit["allow_memories"] and not hit["allow_access"]
    kin=dict(source_id=y,target_id=x,relationship_type="sibling",message="Наши родители")
    b("POST","kin/requests",kin,404)
    b("POST",f"kin/{x}/memory",dict(content="В гостях"),201)
    a("PUT",path,dict(prefs,listed=True,is_public=True,allow_access=True,allow_family=True))
    b("POST",f"memorials/{x}/access/request",dict(requested_role="viewer",message="Друг"),201)
    b("POST","kin/requests",kin,201)
    items=a("GET","kin/center")
    assert {r["kind"] for r in items}=={"kin","access","memory"}
    assert all(r["incoming"] and r["mid"]==x for r in items)
    sent = b("GET","kin/center")
    assert not any(i["incoming"] for i in sent)
    assert {r["kind"] for r in sent} == {"kin", "access", "memory"}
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


def test_push_two_accounts(accounts, db_session, monkeypatch):
    from app.api import push
    from app.services import push_delivery as delivery
    from unittest.mock import Mock
    import time
    a,b,x,y = accounts
    ios = dict(token="a"*64, installation="i"*40, platform="ios", environment="development")
    android = dict(token="b"*100, installation="a"*40, platform="android", environment="production")
    monkeypatch.setattr(delivery,"status",lambda: dict(ios=False,android=False,ios_development=False))
    a("PUT","hub/devices",ios,503)
    monkeypatch.setattr(delivery,"status",lambda: dict(ios=False,android=True,ios_development=True))
    a("PUT","hub/devices",dict(ios, environment="production"),503)
    a("PUT","hub/devices",ios)
    b("PUT","hub/devices",android)
    a("PUT",f"kin/{x}/privacy",dict(is_public=True,listed=True,allow_access=True,
                                     allow_memories=True,allow_family=True))
    b("POST",f"kin/{x}/memory",dict(content="Пример семейной истории"),201)
    event,=a("GET","hub/notifications")["items"]
    assert event["action"] == "review"
    provider=Mock()
    provider.deliver.return_value="sent"
    def run(data):
        device=db_session.get(push.Device,data["installation"])
        push.dispatch(db_session,device,provider,int(time.time()))
        db_session.commit()
    run(android)
    provider.deliver.assert_not_called()
    run(ios)
    run(ios)
    provider.deliver.assert_called_once_with(db_session.get(push.Device,ios["installation"]),event["id"])
    a("POST",f"memorials/{x}/memories/{event['ref']}/approve")
    answer,=b("GET","hub/notifications")["items"]
    assert answer["action"]=="open"
    provider.reset_mock()
    provider.deliver.return_value="retry"
    run(android)
    assert db_session.get(push.Device,android["installation"]).failures==1
    provider.deliver.return_value="sent"
    run(android)
    assert provider.deliver.call_count==2 and provider.deliver.call_args.args[1]==answer["id"]
    # Other accounts cannot revoke a device by installation ID.
    a("DELETE","hub/devices/"+android["installation"])
    assert db_session.get(push.Device,android["installation"])
    # Account switch on the same phone. No replay of old events.
    new=dict(ios,installation="n"*40)
    b("PUT","hub/devices",new)
    assert not db_session.get(push.Device,ios["installation"])
    provider.reset_mock()
    run(new)
    provider.deliver.assert_not_called()
    b("POST",f"kin/{x}/memory",dict(content="Второе воспоминание"),201)
    run(new)
    provider.deliver.assert_not_called()
    b("DELETE","hub/devices/"+new["installation"])
    assert not db_session.get(push.Device,new["installation"])
    b("POST","auth/me/delete",dict(email=b("GET","auth/me")["email"],confirmation="УДАЛИТЬ"))
    assert not db_session.query(push.Device).count()


def test_push_payloads(monkeypatch):
    import httpx
    import json
    from app.api.push import Device
    from app.services import push_delivery as delivery
    requests=[]
    def receive(request):
        requests.append(request)
        if len(requests)<=2:
            return httpx.Response(200)
        return httpx.Response(404,json={"error":{"details":[{"errorCode":"UNREGISTERED"}]}})
    monkeypatch.setattr(delivery,"credentials",lambda:{"google":{"project_id":"demo"}})
    with httpx.Client(transport=httpx.MockTransport(receive)) as client:
        provider=delivery.Provider(client)
        monkeypatch.setattr(provider,"bearer",lambda platform:"test")
        device=Device(installation="i"*40,platform="ios",token="a"*64,environment="development")
        assert provider.deliver(device,"event:7")=="sent"
        assert requests[0].url.host=="api.sandbox.push.apple.com"
        assert requests[0].headers["apns-push-type"]=="alert"
        ios=json.loads(requests[0].content)
        assert ios["aps"]["alert"]==delivery.ALERT and ios["event_id"]=="event:7"
        assert ios["body"] == {"event_id":"event:7","installation":device.installation}
        device.platform="android"
        assert provider.deliver(device,"event:9")=="sent"
        msg=json.loads(requests[1].content)["message"]
        assert msg["notification"]==delivery.ALERT and msg["data"]["event_id"]=="event:9"
        assert json.loads(msg["data"]["body"]) == {"event_id":"event:9","installation":device.installation}
        assert msg["android"]["notification"]["channel_id"]=="vspomin"
        assert provider.deliver(device,"event:10")=="expired"


def test_push_queue_suppresses_history_and_read_items(accounts, db_session, monkeypatch):
    from app.api import push
    from app.services import push_delivery as delivery
    from unittest.mock import Mock
    from sqlalchemy.orm import sessionmaker
    a,b,x,y=accounts
    monkeypatch.setattr(delivery,"status",lambda: dict(ios=False,android=True,ios_development=False))
    monkeypatch.setattr(push,"SessionLocal",sessionmaker(bind=db_session.get_bind()))
    a("PUT",f"kin/{x}/privacy",dict(is_public=True,listed=True,allow_access=True,
                                     allow_memories=True,allow_family=True))
    b("POST",f"kin/{x}/memory",dict(content="Старая заявка"),201)
    data=dict(token="b"*100,installation="a"*40,platform="android",environment="production")
    a("PUT","hub/devices",data)
    b("POST",f"kin/{x}/memory",dict(content="Просмотренная заявка"),201)
    alert=a("GET","hub/notifications")["items"]
    read=next(n for n in alert if n["ref"]==max(i["ref"] for i in alert))
    a("POST","hub/read",dict(ids=[read["id"]]))
    provider=Mock()
    assert push.process_one(provider)
    provider.deliver.assert_not_called()
    # Renew credentials and simulate an invalidated token. The next scan removes it.
    b("POST",f"kin/{x}/memory",dict(content="Новое уведомление"),201)
    a("PUT","hub/devices",dict(data,token="c"*100))
    db_session.query(push.Device).update({"due":0})
    db_session.commit()
    provider.deliver.return_value="expired"
    assert push.process_one(provider)
    provider.deliver.assert_called_once()
    assert not push.process_one(provider)
    assert not db_session.query(push.Device).count()
