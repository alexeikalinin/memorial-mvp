"""Private, synthetic tree, paged one person at a time."""
from io import BytesIO

from PIL import Image


def test_branch_navigation_and_protected_photo(auth_client, second_user_headers):
    family = "/api/v1/family/memorials"
    pages = "/api/v1/memorials/"
    ids = []
    for name in ("Дочь", "Мама", "Бабушка"):
        page = auth_client.post(pages, json={"name": name, "is_public": False})
        assert page.status_code == 201
        ids.append(page.json()["id"])
    child, mother, grandmother = ids
    for start, target in [(child, mother), (mother, grandmother)]:
        link = auth_client.post(f"{family}/{start}/relationships", json={
            "related_memorial_id": target, "relationship_type": "parent",
        })
        assert link.status_code == 201, link.text
    photos = []
    for color in ("brown", "gold"):
        image = BytesIO()
        Image.new("RGB", (480, 480), color).save(image, format="PNG")
        photo = auth_client.post(f"{pages}{mother}/media/upload",
                                 files={"file": (f"{color}.png", image.getvalue(), "image/png")})
        assert photo.status_code == 201
        photos.append(photo.json()["id"])
    portrait = f"/api/v1/media/avatar/{photos[0]}.jpg"
    assert auth_client.get(portrait).headers["content-type"] == "image/jpeg"
    assert auth_client.get(portrait, headers=second_user_headers).status_code in (403, 404)

    def branch(mid):
        response = auth_client.get(f"{family}/{mid}/full-tree?max_depth=1&branch=true")
        assert response.status_code == 200
        return {node["memorial_id"]: node for node in response.json()["nodes"]}

    first = branch(child)
    assert set(first) == {child, mother}
    assert first[mother]["has_more"]
    assert first[mother]["avatar_photo_id"] == photos[0]
    assert set(branch(mother)) == set(ids)
