from app.models import Memorial, User, RelativeCard
from app.config import settings


def test_private_cards_and_deep_search(auth_client, memorial, second_user_headers, db_session, monkeypatch):
    monkeypatch.setattr(settings, "DEBUG", False)
    monkeypatch.setattr(settings, "GLOBAL_ADMIN_EMAILS", "")
    base = '/api/v1/family'
    root = memorial['id']
    url = f'{base}/memorials/{root}'
    owner = db_session.get(User, db_session.get(Memorial, root).owner_id)
    owner.subscription_plan = 'free'
    owner.is_demo = False
    db_session.commit()
    count = db_session.query(Memorial).count()
    mid = root
    ids = []
    for i in range(13):
        r = auth_client.post(f'{base}/memorials/{mid}/cards', json=dict(
            name=f'Алёна {i}', relationship_type='parent', birth_date='1951-10-12'))
        assert r.status_code == 201, r.text
        mid = r.json()['memorial_id']
        ids.append(mid)
    assert db_session.query(Memorial).count() == count
    assert auth_client.delete(f'/api/v1/memorials/{root}').status_code == 409
    assert len(auth_client.get(url+'/full-tree').json()['nodes']) == 1
    assert len(auth_client.get(url+'/full-tree?cards=true&branch=true&max_depth=2').json()['nodes']) == 3
    assert auth_client.get(url+'/tree-search',params={'q':'алена 12'}).json()[0]['memorial_id'] == mid
    assert len(auth_client.get(url+f'/full-tree?cards=true&branch=true&target={mid}').json()['nodes']) == 14
    path = f'{base}/cards/{-ids[0]}'
    assert auth_client.post(path+'/convert',headers=second_user_headers).status_code == 404
    assert auth_client.post(path+'/convert').status_code == 402
    assert db_session.query(RelativeCard).count() == 13
    owner.subscription_plan = 'plus'
    db_session.commit()
    assert auth_client.patch(path,json={'is_living':True}).status_code == 422
    assert auth_client.patch(path,json={'is_living':True,'consent':True}).status_code == 200
    assert auth_client.post(path+'/convert').status_code == 409
    assert auth_client.patch(path,json={'is_living':False}).status_code == 200
    for i in (1,0):
        result = auth_client.post(f'{base}/cards/{-ids[i]}/convert')
        assert result.status_code == 201, result.text
    assert len(auth_client.get(url+f'/full-tree?cards=true&branch=true&target={mid}').json()['nodes']) == 14
    assert len(auth_client.get(url+'/full-tree').json()['nodes']) == 3
    assert auth_client.post(path+'/convert').status_code == 404
