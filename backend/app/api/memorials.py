"""
API endpoints для работы с мемориалами, медиа и воспоминаниями.
"""
from fastapi import Form, APIRouter, Depends, HTTPException, Query, UploadFile, File, status
from fastapi.responses import StreamingResponse
from sqlalchemy import or_, func, select
from sqlalchemy.orm import Session, joinedload
from typing import List, Optional
import uuid
from pathlib import Path
from datetime import datetime, timezone

from app.auth import (
    get_current_user,
    get_optional_user,
    get_optional_authenticated_user,
    has_site_wide_memorial_owner,
    require_memorial_access,
)
from app.db import get_db
from app.api.stories import current_draft, read_audio, mark_recordings
from app.models import StoryRecording, StoryDraft
from app.i18n import get_lang, tr
from app.models import Memorial, Media, Memory, MediaType, MemorialAccess, MemorialInvite, User, UserRole
from app.schemas import (
    MemorialCreate,
    MemorialResponse,
    MemorialDetailResponse,
    MemorialListItem,
    MemorialUpdate, SceneUpdate,
    MediaResponse,
    MemoryCreate,
    MemoryResponse,
    MemoryUpdate,
    PublicMemorySubmit,
    SetCoverRequest,
    SetPortraitRequest,
    TimelineItem,
)
from app.config import settings
from app.services.billing import check_memorial_limit
from en_memorials_manifest import EXPECTED_EN_NAMES
from app.services.media_service import (
    generate_all_thumbnails,
    validate_image_file,
    get_image_dimensions,
    optimize_image,
    is_image_file,
)
from app.services.video_service import (
    validate_video_file,
    get_video_info,
    generate_video_thumbnail,
    is_video_file,
)
from app.services.s3_service import (
    upload_file_to_s3,
    get_presigned_upload_url,
    get_presigned_download_url,
    get_public_url,
)

router = APIRouter(prefix="/memorials", tags=["memorials"])

# Создание директорий для загрузок
UPLOAD_DIR = Path("uploads")
UPLOAD_DIR.mkdir(exist_ok=True)
THUMBNAILS_DIR = UPLOAD_DIR / "thumbnails"
THUMBNAILS_DIR.mkdir(exist_ok=True)


def _build_public_memorial_url(memorial_id: int) -> str:
    base = (settings.PUBLIC_FRONTEND_URL or settings.FRONTEND_URL or "http://localhost:5173").rstrip("/")
    lower = base.lower()
    if lower in ("https://vspomin.ai", "https://www.vspomin.ai", "https://vspomin.ai/app", "https://www.vspomin.ai/app"):
        return f"https://vspomin.ai/app/m/{memorial_id}"
    if lower.endswith("/app"):
        return f"{base}/m/{memorial_id}"
    if "localhost" in lower or "127.0.0.1" in lower:
        return f"{base}/m/{memorial_id}"
    return f"{base}/app/m/{memorial_id}"


def get_media_type_from_mime(mime_type: str) -> MediaType:
    """Определяет тип медиа по MIME типу."""
    if mime_type.startswith("image/"):
        return MediaType.PHOTO
    elif mime_type.startswith("video/"):
        return MediaType.VIDEO
    elif mime_type.startswith("audio/"):
        return MediaType.AUDIO
    else:
        return MediaType.DOCUMENT


@router.get("/", response_model=List[MemorialListItem])
async def list_memorials(
    language: Optional[str] = None,
    personal: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Получить список мемориалов, к которым у текущего пользователя есть доступ.
    """
    # Subquery counts — один запрос вместо N*2
    memories_count_sq = (
        db.query(Memory.memorial_id, func.count(Memory.id).label("cnt"))
        .filter(Memory.status == "approved")
        .group_by(Memory.memorial_id)
        .subquery()
    )
    media_count_sq = (
        db.query(Media.memorial_id, func.count(Media.id).label("cnt"))
        .group_by(Media.memorial_id)
        .subquery()
    )
    # Legacy directory includes public links. A personal album requires membership.
    # exists() вместо IN (subquery) — стабильнее в SQLAlchemy 2.x / PostgreSQL
    access_via_acl = select(MemorialAccess.memorial_id).where(
        MemorialAccess.memorial_id == Memorial.id,
        MemorialAccess.user_id == current_user.id,
    )
    q = (
        db.query(
            Memorial,
            func.coalesce(memories_count_sq.c.cnt, 0).label("memories_count"),
            func.coalesce(media_count_sq.c.cnt, 0).label("media_count"),
        )
        .outerjoin(memories_count_sq, Memorial.id == memories_count_sq.c.memorial_id)
        .outerjoin(media_count_sq, Memorial.id == media_count_sq.c.memorial_id)
    )
    elevated = has_site_wide_memorial_owner(current_user)
    # Hide archived demo owners from the directory, including for administrators.
    q = q.filter(~(
        (Memorial.language == "en") & Memorial.name.in_(EXPECTED_EN_NAMES)
        & Memorial.owner_id.in_(select(User.id).where(User.is_demo.is_(True)))
    ))
    if not elevated:
        from app.api.kin import Privacy
        unlisted = db.query(Privacy.mid).filter(Privacy.listed.is_(False))
        q = q.filter(or_(access_via_acl.exists(), ~Memorial.id.in_(unlisted)))
        q = q.filter(access_via_acl.exists() if personal else or_(Memorial.is_public == True, access_via_acl.exists()))
    if language:
        q = q.filter(Memorial.language == language)
    rows = q.order_by(Memorial.created_at.desc()).all()
    # Return the same role as the detail view without loading each person's media and memories.
    roles = {} if elevated or not rows else {
        mid: role.value for mid, role in db.query(MemorialAccess.memorial_id, MemorialAccess.role)
        .filter(MemorialAccess.user_id == current_user.id).all()
    }
    # Подтягиваем file_url для обложек одним запросом
    cover_ids = [m.cover_photo_id for m, _, _ in rows if m.cover_photo_id]
    cover_urls: dict[int, str] = {}
    if cover_ids:
        media_rows = db.query(Media.id, Media.file_url).filter(Media.id.in_(cover_ids)).all()
        cover_urls = {mid: url for mid, url in media_rows if url}

    from app.api.hub import Profile
    profiles = dict(db.query(Profile.mid, Profile.data).filter(Profile.mid.in_([m.id for m, _, _ in rows])).all())
    return [
        MemorialListItem(
            birth_year=m.birth_date.year if m.birth_date else profiles.get(m.id, {}).get("birth_year_only"),
            death_year=m.death_date.year if m.death_date else profiles.get(m.id, {}).get("death_year_only"),
            current_user_role=UserRole.OWNER.value if elevated else roles.get(m.id),
            id=m.id,
            name=m.name,
            gender=m.gender,
            maiden_name=m.maiden_name,
            description=m.description,
            birth_date=m.birth_date,
            death_date=m.death_date,
            is_public=m.is_public,
            cover_photo_id=m.cover_photo_id,
            cover_photo_url=cover_urls.get(m.cover_photo_id) if m.cover_photo_id else None,
            memories_count=mc,
            media_count=mc2,
            language=getattr(m, "language", "ru"),
            created_at=m.created_at,
            updated_at=m.updated_at,
            is_demo_seed=False,  # Demo owners were filtered above. Names alone are not unique.
        )
        for m, mc, mc2 in rows
    ]


@router.get("/demo", response_model=List[MemorialListItem])
async def list_demo_memorials(db: Session = Depends(get_db)):
    """
    Public endpoint — returns all memorials owned by demo users (no auth required).
    Used by the /demo landing page to showcase families.
    """
    memories_count_sq = (
        db.query(Memory.memorial_id, func.count(Memory.id).label("cnt"))
        .filter(Memory.status == "approved")
        .group_by(Memory.memorial_id).subquery()
    )
    media_count_sq = (
        db.query(Media.memorial_id, func.count(Media.id).label("cnt"))
        .group_by(Media.memorial_id).subquery()
    )
    rows = (
        db.query(
            Memorial,
            func.coalesce(memories_count_sq.c.cnt, 0).label("memories_count"),
            func.coalesce(media_count_sq.c.cnt, 0).label("media_count"),
        )
        .join(User, User.id == Memorial.owner_id)
        .outerjoin(memories_count_sq, Memorial.id == memories_count_sq.c.memorial_id)
        .outerjoin(media_count_sq, Memorial.id == media_count_sq.c.memorial_id)
        .filter(User.is_demo == True, Memorial.is_public == True)
        .order_by(Memorial.birth_date.asc().nulls_last())
        .all()
    )
    cover_ids = [m.cover_photo_id for m, _, _ in rows if m.cover_photo_id]
    cover_urls: dict[int, str] = {}
    if cover_ids:
        media_rows = db.query(Media.id, Media.file_url).filter(Media.id.in_(cover_ids)).all()
        cover_urls = {mid: url for mid, url in media_rows if url}

    return [
        MemorialListItem(
            id=m.id,
            name=m.name,
            gender=m.gender,
            maiden_name=m.maiden_name,
            description=m.description,
            birth_date=m.birth_date,
            death_date=m.death_date,
            is_public=m.is_public,
            cover_photo_id=m.cover_photo_id,
            cover_photo_url=cover_urls.get(m.cover_photo_id) if m.cover_photo_id else None,
            memories_count=mc,
            media_count=mc2,
            language=getattr(m, "language", "en"),
            created_at=m.created_at,
            updated_at=m.updated_at,
            is_demo_seed=True,
        )
        for m, mc, mc2 in rows
    ]


@router.post("/", response_model=MemorialResponse, status_code=status.HTTP_201_CREATED)
async def create_memorial(
    memorial: MemorialCreate,
    lang: str = Depends(get_lang),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Создать новый мемориал. Текущий пользователь автоматически получает роль OWNER.
    """
    check_memorial_limit(current_user, db, lang)
    from app.api import hub
    db_memorial = Memorial(**memorial.model_dump(exclude={"birth_city"} | hub.PERSON), owner_id=current_user.id)
    db.add(db_memorial)
    db.flush()  # получаем id до commit
    from app.api.kin import Directory
    hub.set_identity(db, db_memorial, memorial.model_dump(exclude_unset=True))
    if "birth_city" in memorial.model_fields_set:
        db.add(Directory(mid=db_memorial.id, owner=current_user.id,
                         mode="public" if memorial.is_public else "private",
                         town=" ".join(memorial.birth_city.split())))
    access = MemorialAccess(
        memorial_id=db_memorial.id,
        user_id=current_user.id,
        role=UserRole.OWNER,
    )
    db.add(access)
    db.commit()
    db.refresh(db_memorial)
    return identity_response(db, db_memorial)


def identity_response(db, page, response=None):
    from app.api import hub, kin
    response = response or MemorialResponse.model_validate(page)
    extra = hub.profile(db, page.id)
    for key in hub.PERSON:
        setattr(response, key, extra.get(key))
    row = kin.configuration(db,page)
    response.birth_city = row.town if row else ""
    response.allow_chat = extra.get("allow_chat", True)
    response.allow_signs = extra.get("allow_signs", True)
    return response


@router.get("/{memorial_id}", response_model=MemorialDetailResponse)
async def get_memorial(
    memorial_id: int,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_authenticated_user),
):
    """
    Получить мемориал по ID со всеми медиа и воспоминаниями.
    Публичные мемориалы доступны без авторизации.
    """
    require_memorial_access(memorial_id, current_user, db, allow_public=True)

    memorial = (
        db.query(Memorial)
        .options(joinedload(Memorial.media), joinedload(Memorial.memories))
        .filter(Memorial.id == memorial_id)
        .first()
    )

    # Определяем роль текущего пользователя
    current_user_role = None
    if current_user:
        if has_site_wide_memorial_owner(current_user):
            current_user_role = UserRole.OWNER.value
        else:
            access = db.query(MemorialAccess).filter(
                MemorialAccess.memorial_id == memorial_id,
                MemorialAccess.user_id == current_user.id,
            ).first()
            if access:
                current_user_role = access.role.value

    response = MemorialDetailResponse.model_validate(memorial)
    response.memories = [memory for memory in response.memories if memory.status == "approved"] if current_user else []
    from app.api.kin import permissions
    prefs = permissions(db, memorial)
    response.allow_access = prefs["allow_access"]
    response.allow_memories = prefs["allow_memories"]
    identity_response(db, memorial, response)
    if current_user and current_user.id == memorial.owner_id:
        response.allow_family_context = prefs["allow_family_context"]
    elif not prefs["listed"]:
        response.birth_city = ""
    response.current_user_role = current_user_role
    if current_user_role is None:
        response.tree_layout_json = None
    # Populate is_demo from owner
    owner = db.query(User).filter(User.id == memorial.owner_id).first()
    response.is_demo = bool(owner and getattr(owner, "is_demo", False))
    return response


@router.delete("/{memorial_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_memorial(
    memorial_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Удалить мемориал и все связанные данные (медиа, воспоминания, embeddings).
    Только OWNER может удалить мемориал.
    """
    memorial = require_memorial_access(memorial_id, current_user, db, min_role=UserRole.OWNER)

    # Do not strand private branches or bind them to a future reused ID.
    from app.models import CardLink
    if db.query(CardLink.id).filter((CardLink.source == memorial_id) | (CardLink.target == memorial_id)).first():
        raise HTTPException(409, "В дереве есть связанные личные карточки. Сначала преобразуйте их в мемориалы или удалите карточки.")

    # Удаляем медиафайлы с диска
    for media in memorial.media:
        try:
            if media.file_path and not settings.USE_S3:
                file_path = Path(media.file_path)
                if file_path.exists():
                    file_path.unlink()
            if media.thumbnail_path:
                thumb_path = Path(media.thumbnail_path)
                if thumb_path.exists():
                    thumb_path.unlink()
        except Exception as e:
            print(f"Warning: Error deleting media file: {e}")

    # Удаляем embeddings из векторной БД
    for memory in memorial.memories:
        if memory.embedding_id:
            try:
                from app.services.ai_tasks import delete_memory_embedding
                await delete_memory_embedding(memory.id, memorial_id)
            except Exception as e:
                print(f"Warning: Error deleting embedding for memory {memory.id}: {e}")

    # SQLite development databases may not enforce foreign-key cascades.
    db.query(StoryDraft).filter_by(memorial_id=memorial_id).delete(synchronize_session=False)
    db.query(StoryRecording).filter(StoryRecording.memory_id.in_(
        db.query(Memory.id).filter_by(memorial_id=memorial_id)
    )).delete(synchronize_session=False)
    from app.api.hub import Profile, Notice, Favorite
    for model in (Profile, Notice, Favorite):
        db.query(model).filter_by(mid=memorial.id).delete()
    db.delete(memorial)
    db.commit()
    return None


@router.get("/{memorial_id}/qr")
async def get_qr_code(
    memorial_id: int,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
    lang: str = Depends(get_lang),
):
    """
    Получить QR-код для публичной страницы мемориала (PNG).
    """
    from io import BytesIO
    try:
        import qrcode
    except ImportError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=tr(lang, "qr_lib_missing")
        )

    memorial = require_memorial_access(memorial_id, current_user, db, allow_public=True)



    url = _build_public_memorial_url(memorial_id)

    qr = qrcode.QRCode(version=1, box_size=10, border=4)
    qr.add_data(url)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white")

    buf = BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)

    return StreamingResponse(
        buf,
        media_type="image/png",
        headers={"Content-Disposition": f"attachment; filename=memorial_{memorial_id}_qr.png"},
    )


@router.patch("/{memorial_id}/scene", response_model=MemorialResponse)
async def update_scene(
    memorial_id: int,
    change: SceneUpdate,
    lang: str = Depends(get_lang),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    memorial = require_memorial_access(memorial_id, current_user, db, min_role=UserRole.EDITOR)
    appearance = dict(memorial.appearance_settings or {})
    if change.scene is None:
        appearance.pop("scene", None)
    else:
        if not appearance:
            appearance.update(quote="Warmth that\nstays with us" if lang == "en" else "Тепло, которое\nостаётся с нами",
                              font_dates="sans", flower_type="lilies", flower_color="white")
        appearance["scene"] = change.scene
    memorial.appearance_settings = appearance or None
    db.commit()
    db.refresh(memorial)
    return memorial


@router.patch("/{memorial_id}", response_model=MemorialResponse)
async def update_memorial(
    memorial_id: int,
    memorial_update: MemorialUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Обновить мемориал. Требуется роль EDITOR или выше.
    """
    memorial = require_memorial_access(memorial_id, current_user, db, min_role=UserRole.EDITOR)
    
    update_data = memorial_update.dict(exclude_unset=True)
    from app.api.kin import Directory, Privacy, invalidate
    if "is_public" in update_data and update_data["is_public"] != memorial.is_public:
        if current_user.id != memorial.owner_id:
            raise HTTPException(403, "Only the owner can change visibility")
        db.query(Directory).filter_by(mid=memorial_id).update(
            {"mode": "public" if update_data["is_public"] else "private", "code": None})
        if not update_data["is_public"]:
            db.query(Privacy).filter_by(mid=memorial_id).update({"listed": False})
        invalidate(db, memorial_id)
    if "death_date" in update_data and not update_data["death_date"]:
        db.query(Privacy).filter_by(mid=memorial_id).update({"listed": False})
        if db.query(Directory).filter_by(mid=memorial_id, mode="search").update({"mode": "private"}):
            invalidate(db, memorial_id)
    appearance = update_data.get("appearance_settings")
    if appearance is not None:
        # Older clients replace the decoration object without sending theme fields.
        previous = memorial.appearance_settings or {}
        for key in ("theme", "family_photo_id", "scene"):
            if key not in appearance and key in previous:
                appearance[key] = previous[key]
        photo_id = appearance.get("family_photo_id")
        if photo_id is not None and not db.query(Media.id).filter(
            Media.id == photo_id, Media.memorial_id == memorial_id,
            Media.media_type == MediaType.PHOTO,
        ).first():
            raise HTTPException(status_code=422, detail="Invalid family photo")
    if {"voice_gender", "voice_id", "voice_provider"} & update_data.keys():
        from app.auth import require_actual_memorial_owner
        require_actual_memorial_owner(memorial_id, current_user, db)
    from app.api import hub
    if "birth_city" in update_data:
        city = " ".join((update_data.pop("birth_city") or "").split())
        row = db.get(Directory, memorial_id)
        if not row:
            row = Directory(mid=memorial_id,owner=memorial.owner_id,mode="public" if memorial.is_public else "private")
            db.add(row)
        row.town = city
    fields = {k:update_data.pop(k) for k in hub.PERSON if k in update_data}
    for field, value in update_data.items():
        setattr(memorial, field, value)
    hub.set_identity(db, memorial, {**fields,**update_data})
    
    db.commit()
    db.refresh(memorial)
    return identity_response(db, memorial)


@router.post("/{memorial_id}/media/upload", response_model=MediaResponse, status_code=status.HTTP_201_CREATED)
async def upload_media(
    memorial_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    lang: str = Depends(get_lang),
):
    """
    Загрузить медиа-файл для мемориала. Требуется роль EDITOR или выше.
    """
    memorial = require_memorial_access(memorial_id, current_user, db, min_role=UserRole.EDITOR)

    # Проверка расширения файла
    file_ext = Path(file.filename).suffix[1:].lower()
    if file_ext not in settings.allowed_extensions_list:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=tr(lang, "file_extension_not_allowed", ext=file_ext, allowed=settings.ALLOWED_EXTENSIONS)
        )
    
    # Генерация уникального имени файла
    file_id = str(uuid.uuid4())
    # Storage keys must not inherit user filenames: Supabase rejects Cyrillic
    # and other non-ASCII characters. Keep the original name in Media.file_name.
    file_name = f"{file_id}.{file_ext}"
    file_path = UPLOAD_DIR / file_name
    
    # Сохранение файла
    try:
        contents = await file.read()
        if len(contents) > settings.MAX_UPLOAD_SIZE:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=tr(lang, "file_too_large", max_size=settings.MAX_UPLOAD_SIZE)
            )
        
        with open(file_path, "wb") as f:
            f.write(contents)
        
        # Определение типа медиа
        media_type = get_media_type_from_mime(file.content_type or "application/octet-stream")
        
        # Обработка медиа: валидация, оптимизация, генерация миниатюр/превью
        thumbnail_path = None
        if media_type == MediaType.PHOTO:
            # Валидация изображения
            is_valid, error_msg = validate_image_file(file_path)
            if not is_valid:
                file_path.unlink()
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=tr(lang, "invalid_image_file", error=error_msg)
                )
            
            # Keep the uploaded original; resize only derived previews/references.
            # Генерация миниатюр
            thumbnails = generate_all_thumbnails(file_path, THUMBNAILS_DIR)
            if thumbnails.get("medium"):
                thumbnail_path = thumbnails["medium"]
        
        elif media_type == MediaType.VIDEO:
            # Валидация видео
            is_valid, error_msg = validate_video_file(file_path)
            if not is_valid:
                file_path.unlink()
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=tr(lang, "invalid_video_file", error=error_msg)
                )
            
            # Генерация превью для видео
            video_preview_path = THUMBNAILS_DIR / f"{file_path.stem}_preview.jpg"
            if generate_video_thumbnail(file_path, video_preview_path, time_offset=1.0):
                thumbnail_path = str(video_preview_path)
        
        # Загрузка в S3 / Supabase Storage если настроено
        file_url = None
        s3_key = None
        s3_thumbnail_key = None
        if settings.USE_S3:
            s3_key = f"memorials/{memorial_id}/{file_name}"
            if upload_file_to_s3(file_path, s3_key, file.content_type):
                # Supabase Storage: используем публичный URL; AWS S3: presigned URL
                if settings.supabase_public_url:
                    file_url = get_public_url(s3_key)
                else:
                    file_url = get_presigned_download_url(s3_key, expires_in=86400 * 365)
                file_path.unlink(missing_ok=True)  # удаляем локальную копию

            # Загрузка thumbnail в S3
            if thumbnail_path:
                thumb_local = Path(thumbnail_path)
                if thumb_local.exists():
                    s3_thumbnail_key = f"memorials/{memorial_id}/thumbnails/{thumb_local.name}"
                    if upload_file_to_s3(thumb_local, s3_thumbnail_key, "image/jpeg"):
                        thumb_local.unlink(missing_ok=True)

        # Создание записи в БД
        db_media = Media(
            memorial_id=memorial_id,
            file_path=s3_key if settings.USE_S3 and s3_key else str(file_path),
            file_url=file_url,
            file_name=file.filename,
            file_size=len(contents),
            mime_type=file.content_type,
            media_type=media_type,
            thumbnail_path=s3_thumbnail_key if settings.USE_S3 and s3_thumbnail_key else thumbnail_path,
        )
        db.add(db_media)
        if memorial.owner_id != current_user.id:
            from app.api.hub import emit
            emit(db, memorial.owner_id, memorial_id, "material", "Добавлен новый файл")
        db.commit()
        db.refresh(db_media)
        
        return db_media
    
    except Exception as e:
        # Удаление файла при ошибке
        if file_path.exists():
            file_path.unlink()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=tr(lang, "file_upload_error", error=str(e))
        )


@router.get("/{memorial_id}/media", response_model=List[MediaResponse])
async def get_memorial_media(
    memorial_id: int,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
):
    """
    Получить все медиа-файлы мемориала. Публичные мемориалы доступны без авторизации.
    """
    require_memorial_access(memorial_id, current_user, db, allow_public=True)
    items = db.query(Media).filter(Media.memorial_id == memorial_id).all()
    from app.api.media import signed_media_url
    results = [MediaResponse.model_validate(item) for item in items]
    for item in results:
        if not item.file_url and item.media_type in (MediaType.AUDIO, MediaType.VIDEO):
            base = (settings.PUBLIC_API_URL or "").rstrip("/")
            item.file_url = signed_media_url(f"{base}/api/v1/media/{item.id}", f"media:{item.id}")
    return results


@router.delete("/{memorial_id}/media/{media_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_media(
    memorial_id: int,
    media_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    lang: str = Depends(get_lang),
):
    """
    Удалить медиа-файл мемориала. Требуется роль EDITOR или выше.
    """
    memorial = require_memorial_access(memorial_id, current_user, db, min_role=UserRole.EDITOR)

    # Проверка существования медиа
    media = db.query(Media).filter(
        Media.id == media_id,
        Media.memorial_id == memorial_id
    ).first()

    if not media:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=tr(lang, "media_not_found")
        )
    
    # Удаление файлов с диска
    try:
        # Удаление основного файла
        if media.file_path and not settings.USE_S3:
            file_path = Path(media.file_path)
            if file_path.exists():
                file_path.unlink()
                print(f"✅ Deleted main file: {file_path}")
        
        # Удаление миниатюр (если есть)
        if media.thumbnail_path:
            thumbnail_path = Path(media.thumbnail_path)
            if thumbnail_path.exists():
                thumbnail_path.unlink()
                print(f"✅ Deleted thumbnail: {thumbnail_path}")
        
        # Удаление всех миниатюр для фото (small, medium, large)
        if media.media_type == MediaType.PHOTO:
            file_path = Path(media.file_path)
            for size in ["small", "medium", "large"]:
                thumbnail_path = THUMBNAILS_DIR / f"{file_path.stem}_{size}.jpg"
                if thumbnail_path.exists():
                    thumbnail_path.unlink()
                    print(f"✅ Deleted thumbnail {size}: {thumbnail_path}")
        
        # Удаление анимированного видео (если есть)
        if media.is_animated and media.file_url:
            # Если это анимированное фото, оригинальный файл может быть заменен видео
            # Проверяем, есть ли видео-файл
            if media.file_path and not settings.USE_S3:
                video_path = Path(media.file_path)
                if video_path.exists() and video_path.suffix in ['.mp4', '.mov', '.webm']:
                    video_path.unlink()
                    print(f"✅ Deleted animated video: {video_path}")
        
        # Удаление из S3 если используется
        if settings.USE_S3 and media.file_path:
            try:
                from app.services.s3_service import delete_file_from_s3
                delete_file_from_s3(media.file_path)
                print(f"✅ Deleted file from S3: {media.file_path}")
            except Exception as s3_error:
                print(f"⚠️  Warning: Failed to delete from S3: {s3_error}")
        
    except Exception as file_error:
        print(f"⚠️  Warning: Error deleting files: {file_error}")
        # Продолжаем удаление записи из БД даже если файлы не удалились
    
    if (memorial.appearance_settings or {}).get("family_photo_id") == media.id:
        memorial.appearance_settings = {**memorial.appearance_settings, "family_photo_id": None}
    # Clear both uses of a removed source before deleting its record.
    portrait_options = dict(memorial.portrait_settings or {})
    if memorial.cover_photo_id == media.id:
        memorial.cover_photo_id = None
        portrait_options.pop("cover", None)
    if portrait_options.get("avatar", {}).get("media_id") == media.id:
        portrait_options.pop("avatar", None)
    memorial.portrait_settings = portrait_options
    db.flush()
    # Удаление записи из БД
    db.delete(media)
    db.commit()
    
    print(f"✅ Deleted media {media_id} from memorial {memorial_id}")
    return None


async def _index_story(story, db):
    """The API needs no Celery result subscription. Never block its event loop on Redis."""
    import asyncio
    import logging
    from app.workers.worker import create_memory_embedding_task
    data = dict(memory_id=story.id, memorial_id=story.memorial_id, text=story.content)
    try:
        await asyncio.to_thread(create_memory_embedding_task.apply_async, kwargs=data,
                                ignore_result=True, retry=False)
    except Exception:
        # The story is already committed and remains searchable via the DB fallback.
        try:
            from app.services.ai_tasks import get_embedding, upsert_memory_embedding
            vector = await get_embedding(story.content)
            story.embedding_id = await upsert_memory_embedding(**data, embedding=vector, title=story.title)
            db.commit()
        except Exception:
            db.rollback()
            logging.getLogger(__name__).warning("Story %s saved without vector index", data["memory_id"])


@router.post("/{memorial_id}/memories", response_model=MemoryResponse, status_code=status.HTTP_201_CREATED)
async def create_memory(
    memorial_id: int,
    memory: MemoryCreate,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
    invite_token: Optional[str] = Query(None, description="Инвайт-токен для анонимного вклада"),
    lang: str = Depends(get_lang),
):
    """
    Добавить текстовое воспоминание к мемориалу.
    Доступно авторизованным пользователям (EDITOR+) или держателям invite_token.
    """
    return await _store_story(memorial_id, memory, db, current_user, invite_token, lang)


@router.post("/{memorial_id}/invited-story", response_model=MemoryResponse, status_code=201)
async def invited_story(memorial_id: int, invite_token: str = Form(..., min_length=1),
                        content: str = Form(..., min_length=1, max_length=100000),
                        contributor_name: str = Form(..., min_length=1, max_length=100),
                        title: str = Form("", max_length=255), audio: UploadFile = File(...),
                        db: Session = Depends(get_db), lang: str = Depends(get_lang)):
    if not contributor_name.strip() or not content.strip():
        raise HTTPException(422, "Name and text required")
    memory = MemoryCreate(content=content, title=title or None, contributor_name=contributor_name)
    return await _store_story(memorial_id, memory, db, None, invite_token, lang, audio)


async def _store_story(memorial_id, memory, db, current_user, invite_token, lang, audio=None):
    if invite_token:
        invite = db.query(MemorialInvite).filter(MemorialInvite.token == invite_token).first()
        if not invite or invite.memorial_id != memorial_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=tr(lang, "invite_token_invalid"))
        if invite.expires_at and invite.expires_at.replace(tzinfo=None) < datetime.utcnow():
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=tr(lang, "invite_token_expired"))
        if not invite.permissions.get("add_memories"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=tr(lang, "invite_no_memories_permission"))
        memorial = db.query(Memorial).filter(Memorial.id == memorial_id).first()
        if not memorial:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=tr(lang, "memorial_not_found"))
        # Инкрементируем счётчик использований только при фактическом добавлении
        invite.uses_count = (invite.uses_count or 0) + 1
    elif current_user:
        invite = None
        memorial = require_memorial_access(memorial_id, current_user, db, min_role=UserRole.EDITOR)
    else:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=tr(lang, "authentication_required"))

    draft = None
    if memory.draft_revision:
        if invite_token or not current_user:
            raise HTTPException(403, "Private draft")
        draft = current_draft(db, memorial_id, current_user, memory.draft_revision)
        if not draft or draft.content != memory.content or (memory.title or "") != draft.title or (
                memory.event_date.date().isoformat() if memory.event_date else "") != draft.event_date:
            raise HTTPException(409, "Draft content changed")
    memory_source = "invite" if invite_token else "user"
    db_memory = Memory(
        **memory.model_dump(exclude={"contributor_name", "draft_revision"}),
        memorial_id=memorial_id,
        source=memory_source,
        status="pending" if invite_token else "approved",
        contributor_name=(memory.contributor_name or invite.label) if invite_token else (current_user.full_name or current_user.username),
    )
    db.add(db_memory)
    if current_user and not invite_token:
        from app.services.account_erasure import remember_author
        remember_author(db, db_memory, current_user.id)
        if memorial.owner_id != current_user.id:
            from app.api.hub import emit
            emit(db, memorial.owner_id, memorial_id, "material", "Добавлено воспоминание",ref=db_memory.id)
    attachment = read_audio(audio) if audio else ((draft.file_name, draft.recording) if draft and draft.file_name else None)
    if attachment:
        db.flush()
        db.add(StoryRecording(memory_id=db_memory.id, user_id=current_user.id if current_user else None,
                              file_name=attachment[0], recording=attachment[1]))
    if draft:
        db.delete(draft)
    db.commit()
    db.refresh(db_memory)
    db_memory.has_original = bool(attachment)

    if invite_token:
        return db_memory

    await _index_story(db_memory, db)

    # Инвалидируем кэш персоны аватара — воспоминания изменились
    try:
        import redis
        r = redis.from_url(settings.REDIS_URL)
        r.delete(f"persona:{memorial_id}")
        r.close()
    except Exception:
        pass  # Redis недоступен — кэш истечёт сам по TTL

    return db_memory


@router.patch("/{memorial_id}/memories/{memory_id}", response_model=MemoryResponse)
async def update_memory(
    memorial_id: int,
    memory_id: int,
    memory_update: MemoryUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    lang: str = Depends(get_lang),
):
    """
    Обновить воспоминание. Требуется роль EDITOR или выше.
    """
    memorial = require_memorial_access(memorial_id, current_user, db, min_role=UserRole.EDITOR)

    # Проверка существования воспоминания
    db_memory = db.query(Memory).filter(
        Memory.id == memory_id,
        Memory.memorial_id == memorial_id
    ).first()
    if not db_memory:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=tr(lang, "memory_not_found")
        )
    
    # Сохраняем старый контент для проверки изменений
    old_content = db_memory.content
    content_changed = False
    
    # Обновляем только переданные поля
    update_data = memory_update.dict(exclude_unset=True)
    for field, value in update_data.items():
        if field == "content" and value != old_content:
            content_changed = True
        setattr(db_memory, field, value)
    
    db.commit()
    db.refresh(db_memory)
    
    if content_changed and db_memory.status == "approved":
        await _index_story(db_memory, db)

    return db_memory


@router.delete("/{memorial_id}/memories/{memory_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_memory(
    memorial_id: int,
    memory_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    lang: str = Depends(get_lang),
):
    """
    Удалить воспоминание. Требуется роль EDITOR или выше.
    """
    memorial = require_memorial_access(memorial_id, current_user, db, min_role=UserRole.EDITOR)

    # Проверка существования воспоминания
    db_memory = db.query(Memory).filter(
        Memory.id == memory_id,
        Memory.memorial_id == memorial_id
    ).first()
    if not db_memory:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=tr(lang, "memory_not_found")
        )
    
    # Удаляем embedding из векторной БД
    if db_memory.embedding_id:
        try:
            from app.services.ai_tasks import delete_memory_embedding
            await delete_memory_embedding(memory_id, memorial_id)
        except Exception as e:
            print(f"Warning: Failed to delete embedding: {e}")
    
    # Удаляем воспоминание
    db.query(StoryRecording).filter_by(memory_id=memory_id).delete(synchronize_session=False)
    db.delete(db_memory)
    db.commit()
    
    return None


@router.post("/{memorial_id}/memories/public", response_model=MemoryResponse, status_code=status.HTTP_201_CREATED)
async def submit_public_memory(
    memorial_id: int,
    body: PublicMemorySubmit,
    author=Depends(get_optional_authenticated_user),
    db: Session = Depends(get_db),
    lang: str = Depends(get_lang),
):
    """
    Anyone (anonymous or authenticated) can submit a memory for moderation.
    Goes into status='pending'; owner must approve before it appears publicly.
    """
    memorial = db.query(Memorial).filter(Memorial.id == memorial_id).first()
    if not memorial:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=tr(lang, "memorial_not_found"))
    from app.api.kin import permissions
    if not memorial.is_public or not permissions(db, memorial)["allow_memories"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=tr(lang, "memorial_is_private"))
    db_memory = Memory(
        memorial_id=memorial_id,
        title=body.title,
        content=body.content,
        contributor_name=body.contributor_name,
        source="public",
        status="pending",
    )
    db.add(db_memory)
    if author:
        from app.services.account_erasure import remember_author
        remember_author(db, db_memory, author.id)
    db.commit()
    db.refresh(db_memory)
    return db_memory


@router.get("/{memorial_id}/memories/pending", response_model=List[MemoryResponse])
async def get_pending_memories(
    memorial_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return all pending (unmoderated) memories. Owner/editor only."""
    from app.auth import require_actual_memorial_owner
    memorial = require_actual_memorial_owner(memorial_id, current_user, db)
    rows = db.query(Memory).filter(
        Memory.memorial_id == memorial_id,
        Memory.status == "pending",
    ).order_by(Memory.created_at.asc()).all()
    return mark_recordings(db, rows, current_user, memorial)


@router.post("/{memorial_id}/memories/{memory_id}/approve", response_model=MemoryResponse)
async def approve_memory(
    memorial_id: int,
    memory_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    lang: str = Depends(get_lang),
):
    """Approve a pending memory — makes it publicly visible. Owner/editor only."""
    from app.auth import require_actual_memorial_owner
    require_actual_memorial_owner(memorial_id, current_user, db)
    mem = db.query(Memory).filter(Memory.id == memory_id, Memory.memorial_id == memorial_id).first()
    if not mem:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=tr(lang, "memory_not_found"))
    if mem.status == "approved":
        return mem
    from app.api.hub import moderation
    moderation(db,mem,True)
    mem.status = "approved"
    db.commit()
    db.refresh(mem)
    # Create embedding for newly approved memory
    try:
        from app.workers.worker import create_memory_embedding_task
        create_memory_embedding_task.delay(memory_id=mem.id, memorial_id=memorial_id, text=mem.content)
    except Exception:
        import logging
        logging.getLogger(__name__).warning(
            "Could not queue embedding for approved memory %s; chat uses DB fallback",
            mem.id, exc_info=True,
        )
    return mem


@router.post("/{memorial_id}/memories/{memory_id}/reject", status_code=status.HTTP_204_NO_CONTENT)
async def reject_memory(
    memorial_id: int,
    memory_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    lang: str = Depends(get_lang),
):
    """Reject (delete) a pending memory. Owner/editor only."""
    from app.auth import require_actual_memorial_owner
    require_actual_memorial_owner(memorial_id, current_user, db)
    mem = db.query(Memory).filter(Memory.id == memory_id, Memory.memorial_id == memorial_id).first()
    if not mem:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=tr(lang, "memory_not_found"))
    if mem.status != "pending":
        raise HTTPException(status_code=409, detail="Only pending submissions can be rejected")
    from app.api.hub import moderation
    moderation(db,mem,False)
    db.query(StoryRecording).filter_by(memory_id=memory_id).delete(synchronize_session=False)
    db.delete(mem)
    db.commit()
    return None


@router.get("/{memorial_id}/memories", response_model=List[MemoryResponse])
async def get_memorial_memories(
    memorial_id: int,
    q: Optional[str] = None,
    include_pending: bool = False,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_authenticated_user),
):
    """
    Получить воспоминания мемориала. Гость получает пустой список.
    Approved-only by default; owners/editors can pass include_pending=true.
    """
    memorial = require_memorial_access(memorial_id, current_user, db, allow_public=True)
    if current_user is None:
        return []

    query = db.query(Memory).filter(Memory.memorial_id == memorial_id)
    # Determine if requester has editor+ role
    is_editor = False
    if current_user:
        try:
            from app.auth import require_actual_memorial_owner
            require_actual_memorial_owner(memorial_id, current_user, db)
            is_editor = True
        except HTTPException:
            pass
    if not (is_editor and include_pending):
        query = query.filter(Memory.status == "approved")
    if q:
        pattern = f"%{q}%"
        query = query.filter(
            or_(Memory.title.ilike(pattern), Memory.content.ilike(pattern))
        )
    return mark_recordings(db, query.all(), current_user, memorial)


@router.patch("/{memorial_id}/cover", response_model=MemorialResponse)
async def set_cover_photo(
    memorial_id: int,
    body: SetCoverRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    lang: str = Depends(get_lang),
):
    """
    Установить фото обложки мемориала. Требуется роль EDITOR или выше.
    """
    memorial = require_memorial_access(memorial_id, current_user, db, min_role=UserRole.EDITOR)

    if body.media_id is not None:
        media = db.query(Media).filter(
            Media.id == body.media_id,
            Media.memorial_id == memorial_id,
        ).first()
        if not media:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=tr(lang, "media_not_found_in_memorial")
            )

    if body.media_id is not None and media.media_type != MediaType.PHOTO:
        raise HTTPException(status_code=400, detail="Choose a photo")
    options = dict(memorial.portrait_settings or {})
    options.pop("cover", None)
    memorial.portrait_settings = options
    memorial.cover_photo_id = body.media_id
    db.commit()
    db.refresh(memorial)
    return memorial


@router.patch("/{memorial_id}/portraits/{kind}", response_model=MemorialResponse)
async def set_portrait(
    memorial_id: int,
    kind: str,
    body: SetPortraitRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if kind not in ("cover", "avatar"):
        raise HTTPException(status_code=400, detail="Unknown portrait type")
    memorial = require_memorial_access(memorial_id, current_user, db, min_role=UserRole.EDITOR)
    if body.media_id is not None:
        source = db.query(Media).filter(Media.id == body.media_id, Media.memorial_id == memorial_id).first()
        if not source:
            raise HTTPException(status_code=404, detail="Photo not found in this memorial")
        if source.media_type != MediaType.PHOTO:
            raise HTTPException(status_code=400, detail="Choose a photo")
    elif body.crop is not None:
        raise HTTPException(status_code=422, detail="A crop requires a source photo")
    options = dict(memorial.portrait_settings or {})
    if kind == "cover":
        memorial.cover_photo_id = body.media_id
        options["cover"] = {"crop": body.crop.model_dump() if body.crop else None}
    elif body.media_id is None:
        options.pop("avatar", None)  # Resume following the memorial portrait.
    else:
        options["avatar"] = {"media_id": body.media_id, "crop": body.crop.model_dump() if body.crop else None}
    memorial.portrait_settings = options
    db.commit()
    db.refresh(memorial)
    return memorial


_MONTHS_RU = [
    "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
    "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
]
_MONTHS_EN = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
]


def _month_year_label(dt: datetime, lang: str) -> str:
    if lang == "en":
        return f"{_MONTHS_EN[dt.month - 1]} {dt.year}"
    return f"{_MONTHS_RU[dt.month - 1]} {dt.year}"


@router.get("/{memorial_id}/timeline", response_model=List[TimelineItem])
async def get_timeline(
    memorial_id: int,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_authenticated_user),
):
    """
    Хронологическая лента одобренных воспоминаний для вошедших пользователей.
    Сначала события с датой (по event_date), затем без даты (по дате добавления).
    """
    memorial = require_memorial_access(memorial_id, current_user, db, allow_public=True)

    if current_user is None:
        return []

    lang = (memorial.language or "ru").lower()
    if lang not in ("en", "ru"):
        lang = "ru"
    undated_label = "No date" if lang == "en" else "Без даты"

    dated = (
        db.query(Memory)
        .filter(Memory.memorial_id == memorial_id, Memory.status == "approved", Memory.event_date.isnot(None))
        .order_by(Memory.event_date)
        .all()
    )
    undated = (
        db.query(Memory)
        .filter(Memory.memorial_id == memorial_id, Memory.status == "approved", Memory.event_date.is_(None))
        .order_by(Memory.created_at)
        .all()
    )

    items = []
    for m in dated:
        items.append(
            TimelineItem(
                id=m.id,
                year=m.event_date.year,
                date_label=_month_year_label(m.event_date, lang),
                type="memory",
                title=m.title,
                content=m.content,
                event_date=m.event_date,
            )
        )
    for m in undated:
        ca = m.created_at
        year = ca.year if ca else 0
        items.append(
            TimelineItem(
                id=m.id,
                year=year,
                date_label=undated_label,
                type="memory",
                title=m.title,
                content=m.content,
                event_date=None,
            )
        )
    return items
