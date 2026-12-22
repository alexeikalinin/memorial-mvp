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
        [{'memory_id': 7, 'text': 'Виктор помнил день рождения дочери Сони.'}], listener_relation=relation))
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
    assert ask(second_user_headers) == 'daughter'
    assert ask({'Authorization':''}) is None
    assert not db_session.query(AvatarAnswerCache).filter_by(memorial_id=mid).count()
    assert auth_client.put(url,json={'relation':None}).status_code == 200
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
    monkeypatch.setattr(api, 'get_embedding', AsyncMock(return_value=[0.1]))
    monkeypatch.setattr(api, 'search_similar_memories', AsyncMock(return_value=[{'memory_id':later.id,'score':1}]))
    generate = AsyncMock(return_value=('Ты моя дочка.', [f'memory_{earlier.id}']))
    monkeypatch.setattr(api, 'generate_rag_response', generate)
    body = {'memorial_id':page.id,'question':'Какая была Соня?'}
    assert auth_client.post('/api/v1/ai/avatar/chat',json=body).status_code == 200
    assert [c['memory_id'] for c in generate.call_args.kwargs['context_chunks']] == [earlier.id]
    row = db_session.query(AvatarAnswerCache).one()
    assert not fresh(row,page,[earlier,later],db_session)
    assert auth_client.put(url, json={'relation':None}).status_code == 200
    generate.return_value = ('Моя дочка Соня.', [f'memory_{earlier.id}'])
    assert auth_client.post('/api/v1/ai/avatar/chat',json=body).json()['answer'] == 'Моя дочка Соня.'
