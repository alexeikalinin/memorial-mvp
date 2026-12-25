"""Local-only two-family fixture. Run once per kin.cjs test with an Expo web export directory."""
import os
import sys
from datetime import datetime
from pathlib import Path

if __name__ == "__main__":
    web = Path(sys.argv[1]).resolve(strict=True)
    os.environ["SECRET_KEY"] = "synthetic-only-kin-mobile-test-fixture"
    os.chdir(web.parent)
    import preview_server as f
    import uvicorn
    from fastapi.staticfiles import StaticFiles

    with f.SessionLocal() as db:
        db.get(f.User, 1).is_demo = False
        page = db.get(f.Memorial, 1)
        page.name = "Тестовый Артём"
        page.birth_date = datetime(1945, 7, 1)
        page.death_date = datetime(2001, 12, 2)
        other = f.User(email="kin2@example.com", username="second",
                       hashed_password=f.hash_password("MobileTest123!"),
                       email_verified=True, is_active=True, is_demo=False)
        db.add(other)
        db.flush()
        page = f.Memorial(name="Тестовая Зоя", owner_id=other.id,
                          is_public=False, death_date=datetime(2000, 1, 1))
        db.add(page)
        db.flush()
        db.add(f.MemorialAccess(memorial_id=page.id, user_id=other.id, role=f.UserRole.OWNER))
        db.commit()

    f.app.mount("/", StaticFiles(directory=web, html=True))
    uvicorn.run(f.app, host="127.0.0.1", port=int(os.getenv('KIN_QA_PORT','18301')))
