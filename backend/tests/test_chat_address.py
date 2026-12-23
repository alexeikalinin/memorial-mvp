import asyncio
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.models import User, Memory, AvatarAnswerCache
from app.services.ai_tasks import generate_rag_response


@pytest.mark.parametrize('relation', [None, 'daughter'])
def test_unknown_listener_gets_neutral_repair(monkeypatch, relation):
    import openai
    from app.config import settings
    def reply(**payload):
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(payload)))])
    evidence = [{'memory_id': 7, 'segment_ids': [1]}]
    personal, neutral = 'Когда ты родилась.', 'Когда родилась моя дочь Соня.'
    create = AsyncMock(side_effect=[reply(supported=True, answer=personal, excerpts=evidence),
                        reply(supported=True), reply(supported=True, answer=neutral, excerpts=evidence), reply(supported=True)])
    monkeypatch.setattr(settings, 'OPENAI_API_KEY', 'offline')
    monkeypatch.setattr(openai, 'AsyncOpenAI', lambda **kw: SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=create))))
    result = asyncio.run(generate_rag_response('Какой день ты помнишь?',
        [{'memory_id': 7, 'text': 'Виктор помнил день рождения дочери Сони.'}], listener_relation=relation, listener_mode="informal"))
    assert result == (personal if relation else neutral, ['memory_7'])


def test_confirmed_relation_is_account_scoped(auth_client, public_memorial, second_user_headers, db_session, monkeypatch):
    import app.api.ai as api
    mid = public_memorial['id']
    visitor = db_session.query(User).filter_by(email='other@example.com').one()
    url = f'/api/v1/memorials/{mid}/access'
    assert auth_client.post(url, json={'email':visitor.email,'role':'viewer'}).status_code == 201
    url += f'/{visitor.id}/chat-relation'
    data = {'relation':'daughter'}
    assert auth_client.put(url, json=data, headers=second_user_headers).status_code == 403
    assert auth_client.put(url, json={'relation':'unknown'}).status_code == 422
    assert auth_client.put(url, json=data).status_code == 200
    story = Memory(memorial_id=mid, content='Моя дочь Соня.', embedding_id='local')
    db_session.add(story)
    visitor.email_verified = False
    db_session.commit()
    monkeypatch.setattr(api, 'get_embedding', AsyncMock(return_value=[0.1]))
    monkeypatch.setattr(api, 'search_similar_memories', AsyncMock(return_value=[{'memory_id':story.id,'score':.95}]))
    generate = AsyncMock(return_value=('Моя дочь Соня.', [f'memory_{story.id}']))
    monkeypatch.setattr(api,'generate_rag_response',generate)
    def ask(headers):
        generate.reset_mock()
        res = auth_client.post('/api/v1/ai/avatar/chat?guest_id=synthetic-guest-0001',headers=headers,
            json={'memorial_id':mid,'question':'Я Соня, я твоя дочка. Какой день ты помнишь?'})
        assert res.status_code == 200, res.text
        return generate.call_args.kwargs['listener_relation']
    assert ask(second_user_headers) is None
    visitor.email_verified = True
    db_session.commit()
    assert ask(second_user_headers) is None
    prefs = f'/api/v1/memorials/{mid}/chat-preferences'
    def update(mode, nickname):
        return auth_client.put(prefs, headers=second_user_headers, json=dict(mode=mode, nickname=nickname))
    assert auth_client.get(prefs, headers=second_user_headers).json()['mode'] == 'neutral'
    assert update('formal', 'Софья').status_code == 200
    assert ask(second_user_headers) == 'daughter'
    assert generate.call_args.kwargs['listener_mode'] == 'formal'
    assert 'Софья' not in str(generate.call_args)
    assert 'Софья' not in auth_client.get(f'/api/v1/memorials/{mid}/access').text
    assert update('informal', 'Сонька').status_code == 200
    assert ask(second_user_headers) == 'daughter'
    assert generate.call_args.kwargs['listener_mode'] == 'informal'
    assert update('neutral', 'Сонька').json()['nickname'] is None
    assert ask(second_user_headers) is None
    assert update('informal', 'Сонька').status_code == 200
    assert ask({'Authorization':''}) is None
    assert not db_session.query(AvatarAnswerCache).filter_by(memorial_id=mid).count()
    assert auth_client.put(url,json={'relation':None}).status_code == 200
    assert ask(second_user_headers) is None
    assert update('formal', 'Соня').status_code == 403
    assert auth_client.put(url,json=data).status_code == 200
    assert auth_client.get(prefs, headers=second_user_headers).json()['nickname'] is None
    assert ask(second_user_headers) is None


def test_no_personal_cache_for_guests_or_posthumous_events(auth_client, memorial, db_session, monkeypatch):
    from datetime import datetime
    from app.models import Memorial
    from app.api.featured_answers import fresh
    import app.api.ai as api
    page = db_session.get(Memorial, memorial['id'])
    page.death_date = datetime(2015, 1, 1)
    owner = db_session.get(User, page.owner_id)
    owner.email_verified = True
    earlier = Memory(memorial_id=page.id, content='Моя дочь Соня.', embedding_id='before', event_date=datetime(1994, 1, 1))
    later = Memory(memorial_id=page.id, content='Соня будит Алису.', embedding_id='after',event_date=datetime(2026, 1, 1))
    db_session.add_all([earlier, later])
    db_session.commit()
    url = f'/api/v1/memorials/{page.id}/access/{owner.id}/chat-relation'
    assert auth_client.put(url, json={'relation':'daughter'}).status_code == 200
    prefs = f'/api/v1/memorials/{page.id}/chat-preferences'
    assert auth_client.put(prefs,json={'mode':'informal','nickname':'Сонька'}).status_code == 200
    monkeypatch.setattr(api, 'get_embedding', AsyncMock(return_value=[0.1]))
    monkeypatch.setattr(api, 'search_similar_memories', AsyncMock(return_value=[{'memory_id':later.id,'score':1}]))
    generate = AsyncMock(return_value=('Ты моя дочка.', [f'memory_{earlier.id}']))
    monkeypatch.setattr(api, 'generate_rag_response', generate)
    body = {'memorial_id':page.id,'question':'Какая была Соня?'}
    assert auth_client.post('/api/v1/ai/avatar/chat',json=body).status_code == 200
    assert [c['memory_id'] for c in generate.call_args.kwargs['context_chunks']] == [earlier.id]
    row = db_session.query(AvatarAnswerCache).one()
    assert not fresh(row,page,[earlier,later],db_session)
    assert row.response['answer'].startswith('Сонька, ')
    assert auth_client.put(prefs,json={'mode':'formal','nickname':'Софья'}).status_code == 200
    generate.return_value = ('Я помню этот день.', [f'memory_{earlier.id}'])
    assert auth_client.post('/api/v1/ai/avatar/chat',json=body).json()['answer'] == 'Софья, я помню этот день.'
    neutral = auth_client.post('/api/v1/ai/avatar/chat',json=dict(body,neutral_address=True))
    assert neutral.json()['answer'] == 'Я помню этот день.'
    assert generate.call_args.kwargs['listener_relation'] is None
    assert auth_client.put(url, json={'relation':None}).status_code == 200
    assert auth_client.get(prefs).json()['mode'] == 'neutral'
    body['question'] = 'Что ты помнишь о Соне?'
    generate.return_value = ('Моя дочка Соня.', [f'memory_{earlier.id}'])
    assert auth_client.post('/api/v1/ai/avatar/chat',json=body).json()['answer'] == 'Моя дочка Соня.'

def test_preferences_require_verification_and_valid_name(auth_client, memorial, db_session):
    from app.models import Memorial
    page = db_session.get(Memorial, memorial['id'])
    owner = db_session.get(User, page.owner_id)
    prefs = f'/api/v1/memorials/{page.id}/chat-preferences'
    role = f'/api/v1/memorials/{page.id}/access/{owner.id}/chat-relation'
    put = lambda name: auth_client.put(prefs,json={'mode':'formal','nickname':name})
    assert auth_client.get(prefs,headers={'Authorization':''}).status_code == 401
    assert put('Соня').status_code == 403
    assert auth_client.put(role,json={'relation':'daughter'}).status_code == 200
    owner.email_verified = False
    db_session.commit()
    assert put('Соня').status_code == 403
    owner.email_verified = True
    db_session.commit()
    for name in ['<tag>', 'X'*49, 'Соня\nДочка', '...']:
        assert put(name).status_code == 422
    assert put('  Анна-Мария ').json()['nickname'] == 'Анна-Мария'
    assert auth_client.put(role,json={'relation':'sister'}).status_code == 200
    assert auth_client.get(prefs).json() == dict(mode='neutral',nickname=None,eligible=True,relation='sister')


@pytest.mark.parametrize('mode,wrong,right', [
    ('formal', 'Ты помнишь?', 'Вы помните?'),
    ('informal', 'Вы помните?', 'Ты помнишь?'),
    ('neutral', 'Вы помните?', 'Я помню.'),
    ('neutral', 'Поставьте напоминание.', 'Я помню.'),
    ('formal', 'Помнишь?', 'Помните?'),
    ('informal', 'Помните?', 'Помнишь?'),
])
def test_wrong_address_is_repaired_even_with_verified_facts(monkeypatch, mode, wrong, right):
    import openai
    from app.config import settings
    def completion(**data):
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(data)))])
    excerpts = [{'memory_id': 3, 'segment_ids': [1]}]
    create = AsyncMock(side_effect=[
        completion(supported=True, answer=answer, excerpts=excerpts) if answer else completion(supported=True)
        for answer in (wrong, None, right, None)
    ])
    monkeypatch.setattr(settings, 'OPENAI_API_KEY', 'offline')
    monkeypatch.setattr(openai, 'AsyncOpenAI', lambda **kw: SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=create))))
    result = asyncio.run(generate_rag_response('Что ты помнишь?',
        [{'memory_id': 3, 'text': 'Виктор помнил утро на даче.'}],
        listener_relation='daughter', listener_mode=mode))
    assert result == (right, ['memory_3'])
    assert create.await_count == 4


def test_identity_answer_uses_consent_not_owner_role(auth_client, public_memorial, db_session):
    from app.models import Memorial
    page = db_session.get(Memorial, public_memorial["id"])
    user = db_session.get(User, page.owner_id)
    user.email_verified = True
    db_session.commit()
    url = f"/api/v1/memorials/{page.id}"
    relation = f"{url}/access/{user.id}/chat-relation"

    def ask(text="Ты узнаешь кто я?", headers=None, **options):
        res = auth_client.post("/api/v1/ai/avatar/chat?guest_id=synthetic-guest-identity",
            headers=headers or {}, json=dict(question=text, memorial_id=page.id, **options))
        assert res.status_code == 200
        return res.json()

    neutral = ask()
    assert "Не хочу ошибиться" in neutral["answer"] and not neutral["sources"]
    assert auth_client.put(relation, json={"relation": "daughter"}).status_code == 200
    assert ask()["answer"] == neutral["answer"]
    for mode, name, expected in [("informal", "Соня", "Соня, ты моя дочь."),
                                  ("formal", "Софья", "Софья, вы моя дочь.")]:
        assert auth_client.put(f"{url}/chat-preferences", json=dict(mode=mode, nickname=name)).status_code == 200
        result = ask("Ты узнаёшь, кто я?")
        assert result["answer"] == expected and result["sources"] == ["Ваши настройки обращения"]
        assert ask(neutral_address=True)["answer"] == neutral["answer"]
        assert ask(headers={"Authorization": ""})["answer"] == neutral["answer"]
    assert not db_session.query(AvatarAnswerCache).filter_by(memorial_id=page.id).count()
    assert auth_client.put(relation, json={"relation": None}).status_code == 200
    assert ask()["answer"] == neutral["answer"]
    from app.services.profile_facts import listener_answer
    assert listener_answer("Ты помнишь, кто я на фотографии?", "ru", None) is None
