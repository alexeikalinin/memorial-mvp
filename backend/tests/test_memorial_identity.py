def test_identity_fields_are_optional_and_roundtrip_without_changing_voice(auth_client):
    response=auth_client.post('/api/v1/memorials/',json={'name':'Synthetic Person','gender':'female','maiden_name':'Birth Surname','voice_gender':'male'})
    assert response.status_code == 201
    data=response.json(); mid=data['id']
    assert data['gender']=='female' and data['maiden_name']=='Birth Surname' and data['voice_gender']=='male'
    tree=auth_client.get(f'/api/v1/family/memorials/{mid}/full-tree').json()
    node=next(n for n in tree['nodes'] if n['memorial_id']==mid)
    assert node['gender']=='female' and node['maiden_name']=='Birth Surname'
    result=auth_client.patch(f'/api/v1/memorials/{mid}',json={'gender':'male','maiden_name':None})
    assert result.status_code==200
    assert result.json()['gender']=='male' and result.json()['maiden_name'] is None
    assert auth_client.patch(f'/api/v1/memorials/{mid}',json={'gender':'invalid'}).status_code==422


def test_birth_surname_search_matches_all_tokens_and_respects_access(client, auth_headers, second_user_headers):
    def create(public, death_date="2020-01-01T00:00:00"):
        response = client.post("/api/v1/memorials/", headers=auth_headers, json={
            "name": "Примерова Лада", "gender": "female", "maiden_name": "Тестова",
            "is_public": public, "death_date": death_date,
        })
        assert response.status_code == 201
        return response.json()["id"]

    def search(headers, query):
        response = client.get("/api/v1/family/search", params={"q": query}, headers=headers)
        assert response.status_code == 200
        return response.json()

    public = create(True)
    private = create(False)
    undated = create(True, death_date=None)
    unlisted = create(True)
    privacy = client.put(f"/api/v1/kin/{unlisted}/privacy", headers=auth_headers, json={
        "listed": False, "is_public": True, "allow_access": True,
        "allow_family": True, "allow_memories": True,
    })
    assert privacy.status_code == 200

    # The family picker returns full records, so a directory listing alone
    # cannot grant a visitor access to a private memorial.
    result = search(second_user_headers, "Лада Тестова")
    assert [m["id"] for m in result] == [public]
    assert result[0]["maiden_name"] == "Тестова"
    own = search(auth_headers, "Тестова Лада")
    assert {m["id"] for m in own} == {public, private, undated, unlisted}
    assert not search(auth_headers, "Лада Missing")
    listed = client.get("/api/v1/memorials/", headers=auth_headers).json()
    assert next(m for m in listed if m["id"] == public)["maiden_name"] == "Тестова"


def test_tree_positions_are_not_sent_to_public_visitors(auth_client, second_user_headers):
    page = auth_client.post('/api/v1/memorials/', json={'name': 'Fixture', 'is_public': True}).json()
    path = f"/api/v1/memorials/{page['id']}"
    positions = {'oakRows': [[17, 22]]}
    assert auth_client.patch(path, json={'tree_layout_json': positions}).status_code == 200
    assert auth_client.get(path).json()['tree_layout_json'] == positions
    assert auth_client.get(path, headers=second_user_headers).json().get('tree_layout_json') is None
