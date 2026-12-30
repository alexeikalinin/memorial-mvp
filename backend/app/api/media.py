"""
API endpoints для работы с медиа-файлами (получение, статический сервинг).
"""
from fastapi import APIRouter, HTTPException, status, Request, Response
from fastapi.responses import FileResponse, RedirectResponse, StreamingResponse
import re
from pathlib import Path
from typing import Optional
import mimetypes
import json
from functools import lru_cache
from time import monotonic

from app.db import get_db
from app.auth import get_optional_user, require_memorial_access
from jose import jwt, JWTError
from datetime import datetime, timedelta, timezone


def signed_media_url(url, resource):
    token = jwt.encode({"aud": "media-read", "resource": resource,
                        "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
                       settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return f"{url}?ticket={token}"


def authorize_media(db, user, memorial_id, ticket, resource):
    if ticket:
        try:
            claims = jwt.decode(ticket, settings.SECRET_KEY, algorithms=[settings.ALGORITHM],
                                audience="media-read", options={"require_exp": True, "require_aud": True})
            if claims.get("resource") == resource:
                return
        except JWTError:
            pass
    require_memorial_access(memorial_id, user, db, allow_public=True)

from app.i18n import get_lang, tr
from app.models import Media, MediaType, Memorial
from app.config import settings
from app.services.s3_service import get_public_url, get_s3_client
from app.services.media_service import prepare_avatar_reference
import io
from sqlalchemy.orm import Session
from fastapi import Depends

router = APIRouter(prefix="/media", tags=["media"])

# Корень backend/ — пути в БД вида uploads/... должны резолвиться независимо от cwd uvicorn
_BACKEND_ROOT = Path(__file__).resolve().parent.parent.parent
UPLOAD_DIR = _BACKEND_ROOT / "uploads"


def _resolve_local_path(stored: str | Path) -> Path:
    """Путь из БД (часто относительный uploads/...) → абсолютный под backend."""
    p = Path(stored)
    if p.is_absolute():
        return p
    return _BACKEND_ROOT / p


def _playable_file(request: Request, path: Path, mime_type: str, filename: str):
    """Serve one byte interval for AVPlayer and browsers on older Starlette."""
    stat = path.stat()
    full = FileResponse(path, media_type=mime_type, filename=filename, stat_result=stat,
                        content_disposition_type="inline", headers={"Accept-Ranges": "bytes"})
    value = request.headers.get("range", "")
    validator = request.headers.get("if-range")
    if not value or (validator and validator not in (full.headers["etag"], full.headers["last-modified"])):
        return full
    match = re.fullmatch(r"bytes=([0-9]{0,20})-([0-9]{0,20})", value.strip(), re.I)
    size = stat.st_size
    if not match or not any(match.groups()):
        return full  # Ignore malformed, unsupported units and multipart requests.
    first, last = match.groups()
    start = int(first) if first else max(0, size - int(last))
    end = min(int(last), size - 1) if first and last else size - 1
    if start > end:
        return Response(status_code=416, headers={"Content-Range": f"bytes */{size}", "Accept-Ranges": "bytes"})

    def chunks():
        with path.open("rb") as stream:
            stream.seek(start)
            remaining = end - start + 1
            while remaining:
                piece = stream.read(min(65536, remaining))
                if not piece:
                    break
                remaining -= len(piece)
                yield piece

    headers = dict(full.headers)
    headers.update({"content-range": f"bytes {start}-{end}/{size}", "content-length": str(end - start + 1)})
    return StreamingResponse(chunks(), headers=headers, status_code=206)


@router.get("/audio/{filename}")
async def get_audio_file(request: Request, filename: str, lang: str = Depends(get_lang)):
    """
    Получить аудио-файл по имени файла.
    Используется для обслуживания сгенерированных аудио из чата.
    """
    from app.services.generated_audio import find_generated_audio
    audio_path = find_generated_audio(filename, UPLOAD_DIR / "audio")

    if not audio_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=tr(lang, "audio_file_not_found")
        )

    return _playable_file(request, audio_path, "audio/mpeg", filename)


@router.get("/avatar/{media_id}.jpg")
def get_avatar_reference(media_id: int, db: Session = Depends(get_db), ticket: Optional[str] = None, user=Depends(get_optional_user)):
    """A provider-neutral reference copy; originals and gallery previews stay intact."""
    media = db.query(Media).filter(Media.id == media_id).first()
    if not media:
        raise HTTPException(status_code=404, detail="Media not found")
    authorize_media(db, user, media.memorial_id, ticket, f"avatar:{media.id}")
    if media.media_type != MediaType.PHOTO:
        raise HTTPException(status_code=400, detail="Avatar reference must be a photo")
    return _portrait_response(media)


def _portrait_response(media, crop=None, *, oval=False):
    # Called only after checking access and loading the current photo selection.
    path = _resolve_local_path(media.file_path)
    stamp = path.stat().st_mtime_ns if path.is_file() else None
    reference = _render_portrait(
        media.id, media.file_path, stamp, settings.S3_BUCKET_NAME if settings.USE_S3 else None,
        json.dumps(crop, sort_keys=True), int(monotonic() // 300), oval,
    )
    return Response(reference, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@lru_cache(maxsize=32)
def _render_portrait(media_id, file_path, stamp, bucket, crop_json, window, oval):
    # Uploads use unique keys. Include source revision and crop, never cache authorization.
    source_path = _resolve_local_path(file_path)
    crop = json.loads(crop_json)
    if source_path.is_file():
        source = source_path.read_bytes()
    elif settings.USE_S3:
        client = get_s3_client()
        if client is None:
            raise HTTPException(status_code=503, detail="Photo storage is unavailable")
        output = io.BytesIO()
        try:
            client.download_fileobj(bucket, file_path, output)
        except Exception:
            raise HTTPException(status_code=502, detail="Could not load the original photo")
        source = output.getvalue()
    else:
        raise HTTPException(status_code=404, detail="Original photo not found")
    try:
        reference = prepare_avatar_reference(source, crop, pad_square=False) if oval else prepare_avatar_reference(source, crop)
    except Exception:
        raise HTTPException(status_code=422, detail="Could not prepare the avatar photo; choose another image")
    return reference


@router.get("/portrait/{memorial_id}/{kind}.jpg")
def get_memorial_portrait(memorial_id: int, kind: str, oval: bool = False, db: Session = Depends(get_db), ticket: Optional[str] = None, user=Depends(get_optional_user)):
    if kind not in ("cover", "avatar"):
        raise HTTPException(status_code=400, detail="Unknown portrait type")
    memorial = db.query(Memorial).filter(Memorial.id == memorial_id).first()
    if not memorial:
        raise HTTPException(status_code=404, detail="Memorial not found")
    authorize_media(db, user, memorial_id, ticket, f"portrait:{memorial_id}:{kind}")
    options = memorial.portrait_settings or {}
    selected = options.get("avatar") if kind == "avatar" else None
    media_id = selected.get("media_id") if selected else memorial.cover_photo_id
    crop = selected.get("crop") if selected else options.get("cover", {}).get("crop")
    media = db.query(Media).filter(Media.id == media_id, Media.memorial_id == memorial_id).first()
    if not media or media.media_type != MediaType.PHOTO:
        raise HTTPException(status_code=404, detail="Portrait photo not found")
    return _portrait_response(media, crop, oval=oval and not ticket)


@router.get("/{media_id_path}")  # Используем path для поддержки расширений
async def get_media_file(
    request: Request,
    media_id_path: str,  # Может быть "10" или "10.jpg"
    thumbnail: Optional[str] = None,
    db: Session = Depends(get_db),
    lang: str = Depends(get_lang),
    user=Depends(get_optional_user),
    ticket: Optional[str] = None,
):
    # Извлекаем media_id из пути (убираем расширение если есть)
    media_id_str = media_id_path.split('.')[0]
    try:
        media_id = int(media_id_str)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=tr(lang, "invalid_media_id")
        )
    """
    Получить медиа-файл по ID.

    Query параметры:
    - thumbnail: размер миниатюры (small, medium, large) - только для изображений
    """
    media = db.query(Media).filter(Media.id == media_id).first()
    if not media:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=tr(lang, "media_not_found")
        )

    authorize_media(db, user, media.memorial_id, ticket, f"media:{media.id}")
    file_path = _resolve_local_path(media.file_path)

    # --- Сначала всегда пробуем локальные файлы (uploads/).
    # При USE_S3=true старый код сразу редиректил в Supabase — локальные сиды/портреты
    # при этом не в bucket → 400 на публичном URL. Прод: файлы в S3; локальная dev: файлы на диске.
    if thumbnail and media.media_type.value == "photo":
        if thumbnail in ("small", "medium", "large"):
            thumb_candidate = UPLOAD_DIR / "thumbnails" / f"{file_path.stem}_{thumbnail}.jpg"
            thumb_resolved = _resolve_local_path(thumb_candidate)
            if thumb_resolved.exists():
                return FileResponse(
                    thumb_resolved,
                    media_type="image/jpeg",
                    filename=f"{media.file_name}_thumb_{thumbnail}.jpg"
                )
            if media.thumbnail_path:
                db_thumb = _resolve_local_path(media.thumbnail_path)
                if db_thumb.exists():
                    return FileResponse(
                        db_thumb,
                        media_type="image/jpeg",
                        filename=f"{media.file_name}_thumb.jpg"
                    )

    if file_path.exists():
        mime_type = media.mime_type or mimetypes.guess_type(str(file_path))[0] or "application/octet-stream"
        if mime_type.startswith(("audio/", "video/")):
            return _playable_file(request, file_path, mime_type, media.file_name)
        return FileResponse(
            file_path,
            media_type=mime_type,
            filename=media.file_name
        )

    # --- Только если на диске нет — публичный URL в Supabase Storage ---
    if settings.USE_S3:
        # Предпочитаем file_url (уже готовый публичный URL из БД)
        if media.file_url:
            return RedirectResponse(url=media.file_url, status_code=302)
        # Фолбэк: строим URL из S3-ключа
        if settings.supabase_public_url:
            if thumbnail and media.media_type.value == "photo" and media.thumbnail_path:
                return RedirectResponse(url=get_public_url(media.thumbnail_path), status_code=302)
            return RedirectResponse(url=get_public_url(str(media.file_path)), status_code=302)

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=tr(lang, "media_file_not_found_on_disk")
    )


@router.get("/{media_id}/info")
async def get_media_info(
    media_id: int,
    db: Session = Depends(get_db),
    lang: str = Depends(get_lang),
    user=Depends(get_optional_user),
    ticket: Optional[str] = None,
):
    """
    Получить информацию о медиа-файле (метаданные).
    """
    media = db.query(Media).filter(Media.id == media_id).first()
    if not media:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=tr(lang, "media_not_found")
        )
    
    authorize_media(db, user, media.memorial_id, ticket, f"media:{media.id}")
    file_path = _resolve_local_path(media.file_path)
    file_exists = file_path.exists()
    
    info = {
        "id": media.id,
        "memorial_id": media.memorial_id,
        "file_name": media.file_name,
        "file_size": media.file_size,
        "mime_type": media.mime_type,
        "media_type": media.media_type.value,
        "is_animated": media.is_animated,
        "has_thumbnail": media.thumbnail_path is not None,
        "file_exists": file_exists,
        "created_at": media.created_at.isoformat() if media.created_at else None,
    }
    
    # Добавляем размеры изображения если доступно
    if media.media_type.value == "photo" and file_exists:
        from app.services.media_service import get_image_dimensions
        dimensions = get_image_dimensions(file_path)
        if dimensions:
            info["width"] = dimensions[0]
            info["height"] = dimensions[1]
    
    return info

