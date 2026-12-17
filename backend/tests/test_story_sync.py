from io import BytesIO
from zipfile import ZipFile
from app.models import StoryDraft, StoryRecording

VOICE = b'RIFF' + b'1234WAVE' + bytes(range(255))
FILES = {'audio': ('sample.wav', VOICE, 'audio/wav')}


def test_sync_and_publish(auth_client, memorial, second_user_headers, db_session):
    base = f"/api/v1/memorials/{memorial['id']}"
    url = base + '/draft'
    assert auth_client.get(url).json() is None
    r = auth_client.put(url, data={'content': 'One'}, files=FILES)
    assert r.status_code == 200, r.text
    first = r.json()['revision']
    assert auth_client.get(url).json()['content'] == 'One'
    audio = url + '/audio?revision=' + first
    assert auth_client.get(audio).content == VOICE
    assert auth_client.get(audio, headers=second_user_headers).status_code == 403
    assert auth_client.get(url, headers={'Authorization': ''}).status_code == 401
    assert auth_client.put(url, data={'content': 'stale'}).status_code == 409
    updated = auth_client.put(url, data={'revision': first, 'content': 'Second device', 'transcribed': 'true'}).json()
    assert updated['transcribed'] and updated['revision'] != first
    assert auth_client.delete(url, params={'revision': first}).status_code == 409
    assert auth_client.get(audio).status_code == 404
    assert not db_session.query(StoryRecording).count()
    data = {'content': 'Second device', 'draft_revision': updated['revision']}
    response = auth_client.post(base + '/memories', json=data)
    assert response.status_code == 201, response.text
    assert response.json()['has_original']
    assert not db_session.query(StoryDraft).count()
    assert auth_client.post(base + '/memories', json=data).status_code == 409
    assert auth_client.get(base + '/memories').json()[0]['has_original']
    path = base + '/memories/' + str(response.json()['id']) + '/original'
    assert auth_client.get(path).content == VOICE
    assert auth_client.get(path, headers=second_user_headers).status_code == 403
    assert auth_client.get(path, headers={'Authorization': ''}).status_code == 401
    with ZipFile(BytesIO(auth_client.get('/api/v1/account/export').content)) as z:
        assert any(z.read(name) == VOICE for name in z.namelist() if name.endswith('.wav'))


    assert auth_client.delete(path.removesuffix('/original')).status_code == 204
    assert auth_client.get(path).status_code == 404
    assert not db_session.query(StoryRecording).count()


def test_discard_and_remove(auth_client, public_memorial):
    url = f"/api/v1/memorials/{public_memorial['id']}/draft"
    assert auth_client.put(url, files={'audio': ('bad.mp3', b'not audio')}).status_code == 415
    draft = auth_client.put(url, files=FILES).json()
    draft = auth_client.put(url, data={'revision': draft['revision'], 'remove_audio': 'true'}).json()
    assert draft['file_name'] is None
    assert auth_client.delete(url, params={'revision': draft['revision']}).status_code == 204
    assert auth_client.get(url).json() is None


def test_invited_recording_requires_permission_and_moderation(auth_client, memorial):
    mid = memorial['id']
    url = f'/api/v1/memorials/{mid}'
    data = {'contributor_name': 'Guest', 'content': 'Memory', 'invite_token': 'bad'}
    assert auth_client.post(url+'/invited-story', data=data, files=FILES).status_code == 403
    data['invite_token'] = auth_client.post(f'/api/v1/invites/memorials/{mid}/create',
        json={'label': 'Guest', 'permissions': {'add_memories': True}}).json()['token']
    saved = auth_client.post(url+'/invited-story', data=data, files=FILES, headers={'Authorization': ''})
    assert saved.status_code == 201 and saved.json()['status'] == 'pending'
    assert auth_client.get(url+'/memories').json() == []
    pending = auth_client.get(url+'/memories/pending').json()[0]
    assert pending['has_original']
    assert auth_client.get(url+f"/memories/{pending['id']}/original").content == VOICE
