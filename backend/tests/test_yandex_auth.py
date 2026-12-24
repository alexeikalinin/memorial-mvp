"""Security and account continuity for Yandex web sign-in; no real provider calls."""
from datetime import datetime, timedelta
from urllib.parse import urlparse, parse_qs
import httpx
import pytest
from app.api import yandex_auth as api
from app.models import User
from app.yandex_auth_models import YandexIdentity, YandexAttempt, YandexTicket


@pytest.fixture(autouse=True)
def configured(monkeypatch):
    monkeypatch.setattr(api.settings, 'YANDEX_CLIENT_ID', 'test-client')
    monkeypatch.setattr(api.settings, 'YANDEX_CLIENT_SECRET', 'test-secret')
    monkeypatch.setattr(api.settings, 'PUBLIC_API_URL', 'http://testserver')
    monkeypatch.setattr(api.settings, 'FRONTEND_URL', 'http://frontend/app')
    monkeypatch.setattr(api.settings, 'DEBUG', False)


def start(client, link=False, headers=None):
    verifier = 'v' * 43
    r = client.post('/api/v1/auth/yandex/start', json={'challenge': api.challenge(verifier), 'link': link}, headers=headers or {})
    assert r.status_code == 200
    qs = parse_qs(urlparse(r.json()['url']).query)
    assert qs['code_challenge_method'] == ['S256']
    return qs['state'][0], verifier


def provider(monkeypatch, **override):
    info = {'id': 'yandex-123', 'client_id': 'test-client', 'default_email': 'yandex@example.com', 'real_name': 'Yandex User'}
    info.update(override)
    calls = []
    class Client:
        def __init__(self, **kwargs): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *args): pass
        async def post(self, url, data):
            calls.append(data)
            return httpx.Response(200, json={'access_token': 'private-provider-token'})
        async def get(self, url, **kwargs):
            return httpx.Response(200, json=info)
    monkeypatch.setattr(api.httpx, 'AsyncClient', Client)
    return calls


def complete(client, state):
    return client.get('/api/v1/auth/yandex/callback', params={'code': 'provider-code', 'state': state}, follow_redirects=False)


def exchange(client, response, verifier):
    fragment = parse_qs(urlparse(response.headers['location']).fragment)
    return client.post('/api/v1/auth/yandex/exchange', json={'code': fragment['yandex_code'][0], 'verifier': verifier})


def test_registration_repeat_and_single_use(client, db_session, monkeypatch):
    calls = provider(monkeypatch)
    state, verifier = start(client)
    response = complete(client, state)
    assert 'token=' not in response.headers['location']
    assert db_session.query(YandexAttempt).count() == 0
    first = exchange(client, response, verifier)
    assert first.status_code == 200 and first.json()['new_user'] is True
    assert exchange(client, response, verifier).status_code == 400
    me = client.get('/api/v1/auth/me', headers={'Authorization': 'Bearer ' + first.json()['access_token']})
    uid = me.json()['id']
    assert me.json()['email_verified'] is True
    assert calls[0]['code_verifier']
    state, verifier = start(client)
    again = exchange(client, complete(client, state), verifier)
    assert again.status_code == 200 and again.json()['new_user'] is False
    assert db_session.query(User).count() == 1
    assert db_session.query(YandexIdentity).one().user_id == uid


def test_state_cookie_and_replay(client, monkeypatch):
    calls = provider(monkeypatch)
    state, _ = start(client)
    cookie = client.cookies.get(api.COOKIE)
    client.cookies.clear()
    assert 'expired' in complete(client, state).headers['location']
    assert not calls
    client.cookies.set(api.COOKIE, cookie)
    assert 'yandex_code' in complete(client, state).headers['location']
    assert 'expired' in complete(client, state).headers['location']
    assert len(calls) == 1


def test_email_collision_then_explicit_link(client, registered_user, auth_headers, db_session, monkeypatch):
    provider(monkeypatch, default_email='TEST@example.com')
    state, _ = start(client)
    assert 'existing_account' in complete(client, state).headers['location']
    assert db_session.query(YandexIdentity).count() == 0
    assert client.post('/api/v1/auth/yandex/start', json={'challenge': 'a'*43, 'link': True}).status_code == 401
    state, verifier = start(client, link=True, headers=auth_headers)
    result = exchange(client, complete(client, state), verifier)
    assert result.status_code == 200
    assert db_session.query(YandexIdentity).one().user_id == registered_user['id']
    assert db_session.query(User).count() == 1


@pytest.mark.parametrize('override', [{'id': None}, {'default_email': None}, {'client_id': 'wrong'}, {'default_email': 'bad'}])
def test_missing_profile_rejected(client, db_session, monkeypatch, override):
    provider(monkeypatch, **override)
    state, _ = start(client)
    assert 'profile' in complete(client, state).headers['location']
    assert db_session.query(YandexIdentity).count() == 0


def test_frontend_verifier_and_expiry(client, db_session, monkeypatch):
    provider(monkeypatch)
    state, verifier = start(client)
    response = complete(client, state)
    assert exchange(client, response, 'x'*43).status_code == 400
    ticket = db_session.query(YandexTicket).one()
    ticket.expires_at = datetime.utcnow() - timedelta(seconds=1)
    db_session.commit()
    assert exchange(client, response, verifier).status_code == 400


def test_expired_state_and_cancel(client, db_session, monkeypatch):
    calls = provider(monkeypatch)
    state, _ = start(client)
    attempt = db_session.query(YandexAttempt).one()
    attempt.expires_at = datetime.utcnow() - timedelta(seconds=1)
    db_session.commit()
    assert 'expired' in complete(client, state).headers['location']
    state, _ = start(client)
    response = client.get('/api/v1/auth/yandex/callback', params={'state':state, 'error':'access_denied'}, follow_redirects=False)
    assert 'cancelled' in response.headers['location'] and not calls


def test_disabled_user_cannot_return(client, db_session, monkeypatch):
    provider(monkeypatch)
    state, verifier = start(client)
    response = complete(client, state)
    db_session.query(User).update({'is_active':False})
    db_session.commit()
    assert exchange(client, response, verifier).status_code == 400
    state, _ = start(client)
    assert 'inactive' in complete(client, state).headers['location']


def test_config_and_secure_cookie(client, monkeypatch):
    monkeypatch.setattr(api.settings, 'PUBLIC_API_URL', 'https://api.example.com')
    response = client.post('/api/v1/auth/yandex/start', json={'challenge':'a'*43})
    cookie = response.headers['set-cookie']
    assert 'HttpOnly' in cookie and 'Secure' in cookie and 'SameSite=lax' in cookie
    monkeypatch.setattr(api.settings, 'YANDEX_CLIENT_SECRET', '')
    assert client.get('/api/v1/auth/yandex/status').json() == {'enabled':False}
    assert client.post('/api/v1/auth/yandex/start', json={'challenge':'a'*43}).status_code == 503


def test_cannot_move_identity_between_users(client, auth_headers, second_user_headers, db_session, monkeypatch):
    provider(monkeypatch)
    state, verifier = start(client, link=True, headers=auth_headers)
    assert exchange(client, complete(client, state), verifier).status_code == 200
    linked = db_session.query(YandexIdentity).one().user_id
    state, _ = start(client, link=True, headers=second_user_headers)
    assert 'linked_elsewhere' in complete(client, state).headers['location']
    assert db_session.query(YandexIdentity).one().user_id == linked


def test_reset_invalidates_pending_link(client, auth_headers, db_session, monkeypatch):
    provider(monkeypatch)
    state, _ = start(client, link=True, headers=auth_headers)
    user = db_session.query(User).filter_by(email='test@example.com').one()
    user.tokens_invalid_before = datetime.utcnow() + timedelta(seconds=1)
    db_session.commit()
    assert 'expired' in complete(client, state).headers['location']
    assert db_session.query(YandexIdentity).count() == 0


def test_provider_failure_is_safe(client, db_session, monkeypatch):
    class Failed:
        def __init__(self, **kwargs): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *args): pass
        async def post(self, *args, **kwargs): raise httpx.ConnectError('unavailable')
    monkeypatch.setattr(api.httpx, 'AsyncClient', Failed)
    state, _ = start(client)
    response = complete(client, state)
    assert 'yandex_error=provider' in response.headers['location']
    assert db_session.query(YandexAttempt).count() == 0
    assert db_session.query(YandexIdentity).count() == 0


def mobile_start(client, verifier='m' * 64):
    proof = api.challenge(verifier)
    response = client.get('/api/v1/auth/yandex/mobile/start', params={'challenge': proof}, follow_redirects=False)
    assert response.status_code == 302
    assert 'no-store' in response.headers['cache-control']
    assert 'HttpOnly' in response.headers['set-cookie']
    redirect = urlparse(response.headers['location'])
    assert redirect.hostname == 'oauth.yandex.ru'
    args = parse_qs(redirect.query)
    assert args['redirect_uri'] == [api.callback_uri()]
    assert args['code_challenge_method'] == ['S256']
    assert args['code_challenge'] != [proof]
    return args['state'][0], verifier


def test_mobile_registration_and_web_continuity(client, monkeypatch, db_session):
    provider(monkeypatch)
    assert client.get('/api/v1/auth/yandex/mobile/status').json()['enabled']
    state, verifier = mobile_start(client)
    response = complete(client, state)
    redirect = urlparse(response.headers['location'])
    assert (redirect.scheme, redirect.netloc, redirect.path) == ('vspomin', 'oauth', '/callback')
    data = parse_qs(redirect.query)
    assert set(data) == {'attempt', 'yandex_code'}
    assert data['attempt'] == [api.challenge(verifier)]
    payload = {'code': data['yandex_code'][0], 'verifier': verifier}
    url = '/api/v1/auth/yandex/exchange'
    assert client.post(url, json={**payload, 'verifier': 'x' * 64}).status_code == 400
    result = client.post(url, json=payload)
    assert result.json()['new_user'] is True
    assert client.post(url, json=payload).status_code == 400
    headers = {'Authorization': 'Bearer ' + result.json()['access_token']}
    assert client.get('/api/v1/auth/me', headers=headers).json()['email'] == 'yandex@example.com'
    web, web_verifier = start(client)
    assert exchange(client, complete(client, web), web_verifier).json()['new_user'] is False
    assert db_session.query(User).count() == 1


def test_mobile_attempts_do_not_replace_web_cookies_or_link_by_email(client, registered_user, monkeypatch, db_session):
    calls = provider(monkeypatch, default_email='test@example.com')
    web, _ = start(client)
    cookie = client.cookies.get(api.COOKIE)
    state, _ = mobile_start(client)
    assert client.cookies.get(api.COOKIE) == cookie
    assert 'yandex_error=existing_account' in complete(client, state).headers['location']
    assert 'yandex_error=existing_account' in complete(client, web).headers['location']
    assert db_session.query(YandexIdentity).count() == 0
    assert len(calls) == 2


def test_mobile_requires_browser_cookie_and_handles_cancel(client, monkeypatch):
    calls = provider(monkeypatch)
    state, _ = mobile_start(client)
    client.cookies.clear()
    assert 'yandex_error=expired' in complete(client, state).headers['location']
    state, verifier = mobile_start(client)
    cancelled = client.get('/api/v1/auth/yandex/callback', params={'state': state, 'error': 'access_denied'},
                           follow_redirects=False)
    assert parse_qs(urlparse(cancelled.headers['location']).query) == {
        'attempt': [api.challenge(verifier)], 'yandex_error': ['cancelled']}
    assert 'yandex_error=expired' in complete(client, state).headers['location']
    assert not calls


@pytest.mark.parametrize('mobile', [False, True])
def test_yandex_first_private_page(client, monkeypatch, mobile):
    provider(monkeypatch)

    def login():
        state, verifier = (mobile_start if mobile else start)(client)
        redirect = urlparse(complete(client, state).headers['location'])
        ticket = parse_qs(redirect.query if mobile else redirect.fragment)['yandex_code'][0]
        result = client.post('/api/v1/auth/yandex/exchange', json={'code': ticket, 'verifier': verifier})
        assert result.status_code == 200
        return {'Authorization': 'Bearer ' + result.json()['access_token']}

    headers = login()
    album = '/api/v1/memorials/?personal=true'
    assert client.get(album, headers=headers).json() == []
    created = client.post('/api/v1/memorials/', headers=headers,
                          json={'name': 'Synthetic first page', 'birth_date': '2000-02-29T00:00:00'})
    assert created.status_code in (200, 201)
    page = created.json()
    assert page['is_public'] is False
    assert page['birth_date'].startswith('2000-02-29')
    assert client.get(f"/api/v1/memorials/{page['id']}").status_code in (401, 403, 404)
    pages = client.get(album, headers=login()).json()
    assert [(row['id'], row['current_user_role']) for row in pages] == [(page['id'], 'owner')]
