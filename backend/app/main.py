"""
Главный файл FastAPI приложения.
"""
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from app.config import settings
from app.db import engine, Base
from app.limiter import limiter
from app.api import health, memorials, ai, media, s3, embeddings, family, invites, access as access_router, waitlist, billing as billing_router
from app.api import yandex_auth, google_web_auth
from app.api import auth as auth_router
from app.api import signs, kin, hub, push
from app.api import mobile_auth, archive, featured_answers, stories

# Создание таблиц в БД (для dev; в production используйте Alembic миграции)
with engine.begin() as connection:
    Base.metadata.create_all(bind=connection)
    if connection.dialect.name == "postgresql":
        from sqlalchemy import text as ddl
        for table in ("push_devices", "activity_events", "activity_seen", "activity_preferences", "page_profiles", "saved_pages", "story_drafts", "story_recordings", "relative_cards", "relative_card_links", "kin_directory", "kin_proposals", "memorial_privacy", "story_authors", "account_cleanup"):
            connection.execute(ddl(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY"))
            connection.execute(ddl(f"REVOKE ALL ON TABLE {table} FROM PUBLIC"))
from app.yandex_auth_models import protect_yandex_tables
protect_yandex_tables(engine)

# Миграция: создаём MemorialAccess(OWNER) для мемориалов, у которых ещё нет записи
from app.db import SessionLocal
from app.models import Memorial, MemorialAccess, User, UserRole
from app.auth import hash_password

def _add_missing_columns():
    """Добавляет новые колонки в существующие таблицы (create_all не обновляет старые таблицы)."""
    from sqlalchemy import text, inspect

    insp = inspect(engine)
    if insp.has_table("memorial_access"):
        columns = {c["name"] for c in insp.get_columns("memorial_access")}
        with engine.begin() as conn:
            clause = "IF NOT EXISTS " if conn.dialect.name == "postgresql" else ""
            for name, size in (("chat_relation", 24), ("chat_mode", 12), ("chat_nickname", 48)):
                if name not in columns:
                    conn.execute(text(f"ALTER TABLE memorial_access ADD COLUMN {clause}{name} VARCHAR({size})"))
    if insp.has_table("memorials"):
        cols = {c["name"] for c in insp.get_columns("memorials")}
        for column, size in (("gender", 20), ("maiden_name", 255)):
            if column not in cols:
                with engine.begin() as conn:
                    conn.execute(text(f"ALTER TABLE memorials ADD COLUMN {column} VARCHAR({size})"))
        if "language" not in cols:
            with engine.begin() as conn:
                conn.execute(
                    text(
                        "ALTER TABLE memorials ADD COLUMN language VARCHAR(5) NOT NULL DEFAULT 'ru'"
                    )
                )
        if "tree_layout_json" not in cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE memorials ADD COLUMN tree_layout_json JSON"))
        if "appearance_settings" not in cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE memorials ADD COLUMN appearance_settings JSON"))
        if "portrait_settings" not in cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE memorials ADD COLUMN portrait_settings JSON"))
        if "voice_tts_model" not in cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE memorials ADD COLUMN voice_tts_model VARCHAR(30)"))
        if "voice_provider" not in cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE memorials ADD COLUMN voice_provider VARCHAR(20)"))
    if insp.has_table("memorial_signs"):
        sign_columns = {c["name"] for c in insp.get_columns("memorial_signs")}
        for column, size in (("comment", 500), ("flower_type", 30), ("flower_color", 20)):
            if column not in sign_columns:
                with engine.begin() as conn:
                    conn.execute(text(f"ALTER TABLE memorial_signs ADD COLUMN {column} VARCHAR({size})"))
    if insp.has_table("users"):
        ucols = {c["name"] for c in insp.get_columns("users")}
        user_alters = []
        if "google_id" not in ucols:
            user_alters.append("ALTER TABLE users ADD COLUMN google_id VARCHAR(255)")
        if "avatar_url" not in ucols:
            user_alters.append("ALTER TABLE users ADD COLUMN avatar_url VARCHAR(500)")
        if "subscription_plan" not in ucols:
            user_alters.append("ALTER TABLE users ADD COLUMN subscription_plan VARCHAR(20) NOT NULL DEFAULT 'free'")
        if "plan_expires_at" not in ucols:
            user_alters.append("ALTER TABLE users ADD COLUMN plan_expires_at TIMESTAMP WITH TIME ZONE")
        if "lifetime_memorial_id" not in ucols:
            user_alters.append("ALTER TABLE users ADD COLUMN lifetime_memorial_id INTEGER")
        if "is_admin" not in ucols:
            user_alters.append("ALTER TABLE users ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT false")
        if "is_demo" not in ucols:
            user_alters.append("ALTER TABLE users ADD COLUMN is_demo BOOLEAN NOT NULL DEFAULT false")
        if "extra_memorials" not in ucols:
            user_alters.append("ALTER TABLE users ADD COLUMN extra_memorials INTEGER NOT NULL DEFAULT 0")
        if "live_sessions_remaining" not in ucols:
            user_alters.append("ALTER TABLE users ADD COLUMN live_sessions_remaining INTEGER NOT NULL DEFAULT 0")
        if "tokens_invalid_before" not in ucols:
            user_alters.append("ALTER TABLE users ADD COLUMN tokens_invalid_before TIMESTAMP WITH TIME ZONE")
        if user_alters:
            with engine.begin() as conn:
                for sql in user_alters:
                    conn.execute(text(sql))

    # user_usage table: live_sessions column
    if insp.has_table("user_usage"):
        usage_cols = {c["name"] for c in insp.get_columns("user_usage")}
        if "live_sessions" not in usage_cols:
            with engine.begin() as conn:
                conn.execute(text(
                    "ALTER TABLE user_usage ADD COLUMN live_sessions INTEGER NOT NULL DEFAULT 0"
                ))


_add_missing_columns()
from app.google_web_auth_models import protect_google_web_tables
protect_google_web_tables(engine)

def _ensure_default_user():
    """Создаёт дефолтного пользователя id=1 для dev-режима (DEBUG=True)."""
    if not settings.DEBUG:
        return
    db = SessionLocal()
    try:
        if not db.query(User).filter(User.id == 1).first():
            user = User(
                id=1,
                email="dev@memorial.app",
                username="dev",
                hashed_password=hash_password("devpassword"),
                is_active=True,
            )
            db.add(user)
            db.commit()
    except Exception:
        db.rollback()
    finally:
        db.close()
_ensure_default_user()

def _migrate_existing_access():
    db = SessionLocal()
    try:
        from sqlalchemy import select as sa_select
        existing_owner_ids = sa_select(MemorialAccess.memorial_id).where(
            MemorialAccess.role == UserRole.OWNER
        )
        memorials_without_access = (
            db.query(Memorial)
            .filter(Memorial.id.notin_(existing_owner_ids))
            .all()
        )
        for m in memorials_without_access:
            access = MemorialAccess(memorial_id=m.id, user_id=m.owner_id, role=UserRole.OWNER)
            db.add(access)
        if memorials_without_access:
            db.commit()
            print(f"Migrated {len(memorials_without_access)} memorials to MemorialAccess table")
    except Exception as e:
        db.rollback()
        print(f"Warning: access migration failed: {e}")
    finally:
        db.close()
_migrate_existing_access()


def _warn_qdrant_if_deployed_without_cloud():
    """Локальный Qdrant по умолчанию недоступен из облачного контейнера (Railway и т.д.)."""
    if settings.VECTOR_DB_PROVIDER != "qdrant":
        return
    if settings.QDRANT_LOCAL_PATH:
        return
    url = (settings.QDRANT_URL or "").lower()
    if "localhost" not in url and "127.0.0.1" not in url:
        return
    if not (os.getenv("RAILWAY_ENVIRONMENT") or os.getenv("RENDER") or os.getenv("DYNO")):
        return
    print(
        "WARNING: QDRANT_URL points to localhost but QDRANT_LOCAL_PATH is empty. "
        "Avatar chat (RAG) will fail until you set QDRANT_URL + QDRANT_API_KEY (Qdrant Cloud) "
        "or a persistent QDRANT_LOCAL_PATH. See backend/.env.example."
    )


_warn_qdrant_if_deployed_without_cloud()

# Создание FastAPI приложения
app = FastAPI(
    title="vspomin.ai API",
    description="API сервиса vspomin.ai — цифровая память и ИИ-аватары",
    version="0.1.0",
    debug=settings.DEBUG,
)

# Настройка CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Rate limiting (slowapi) — глобально на IP из конфига
limiter.default_limits = [settings.RATE_LIMIT_GLOBAL]
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
app.add_middleware(SlowAPIMiddleware)

# Подключение роутеров
@app.on_event('startup')
def start_backups():
    from app.services.snapshot import start_scheduler
    start_scheduler()


app.include_router(stories.router, prefix=settings.API_V1_PREFIX)
app.include_router(archive.router, prefix=settings.API_V1_PREFIX)
app.include_router(health.router, prefix=settings.API_V1_PREFIX)
app.include_router(auth_router.router, prefix=settings.API_V1_PREFIX)
app.include_router(yandex_auth.router, prefix=settings.API_V1_PREFIX)
app.include_router(google_web_auth.router, prefix=settings.API_V1_PREFIX)
app.include_router(mobile_auth.router, prefix=settings.API_V1_PREFIX)
app.include_router(memorials.router, prefix=settings.API_V1_PREFIX)
app.include_router(ai.router, prefix=settings.API_V1_PREFIX)
app.include_router(media.router, prefix=settings.API_V1_PREFIX)
app.include_router(s3.router, prefix=settings.API_V1_PREFIX)
app.include_router(embeddings.router, prefix=settings.API_V1_PREFIX)
app.include_router(hub.router, prefix=settings.API_V1_PREFIX)
app.include_router(push.router, prefix=settings.API_V1_PREFIX)
app.include_router(kin.router, prefix=settings.API_V1_PREFIX)
app.include_router(family.router, prefix=settings.API_V1_PREFIX)
app.include_router(invites.router, prefix=settings.API_V1_PREFIX)
app.include_router(featured_answers.router, prefix=settings.API_V1_PREFIX)
app.include_router(access_router.router, prefix=settings.API_V1_PREFIX)
app.include_router(waitlist.router, prefix=settings.API_V1_PREFIX)
app.include_router(billing_router.router, prefix=settings.API_V1_PREFIX)


@app.on_event("startup")
async def _auto_rebuild_embeddings_if_empty():
    """При старте: если Qdrant-коллекция пустая — перестраиваем embeddings в фоне."""
    import asyncio
    from app.services.ai_tasks import get_vector_db_client, get_embedding, upsert_memory_embedding

    if not settings.OPENAI_API_KEY:
        return

    async def _rebuild():
        try:
            client = get_vector_db_client()
            info = client.get_collection(settings.QDRANT_COLLECTION_NAME)
            if info.points_count > 0:
                print(f"Qdrant: {info.points_count} vectors already present, skipping auto-rebuild.")
                return
        except Exception:
            pass  # коллекция не существует — создастся при первом upsert

        print("Qdrant: collection empty, starting background embedding rebuild...")
        db = SessionLocal()
        try:
            from app.models import Memory
            memories = db.query(Memory).all()
            ok = 0
            for memory in memories:
                try:
                    embedding = await get_embedding(memory.content)
                    eid = await upsert_memory_embedding(
                        memory_id=memory.id,
                        memorial_id=memory.memorial_id,
                        embedding=embedding,
                        text=memory.content,
                    )
                    if eid:
                        memory.embedding_id = eid
                        ok += 1
                except Exception as e:
                    print(f"  embedding error memory_id={memory.id}: {e}")
            db.commit()
            print(f"Qdrant auto-rebuild done: {ok}/{len(memories)} embeddings created.")
        except Exception as e:
            print(f"Qdrant auto-rebuild failed: {e}")
        finally:
            db.close()

    asyncio.create_task(_rebuild())


@app.get("/")
async def root():
    """Корневой endpoint."""
    return {
        "message": "vspomin.ai API",
        "version": "0.1.0",
        "docs": "/docs"
    }


app.include_router(signs.router)

@app.on_event("startup")
async def start_erasure_worker():
    import asyncio
    from app.services.account_erasure import retry_cleanup
    app.state.push_worker = asyncio.create_task(push.worker())
    app.state.erasure_worker = asyncio.create_task(retry_cleanup())


@app.on_event("shutdown")
async def stop_erasure_worker():
    app.state.push_worker.cancel()
    app.state.erasure_worker.cancel()
