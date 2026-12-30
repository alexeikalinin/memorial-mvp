"""
Health check endpoint.
"""
from fastapi import APIRouter, Request

router = APIRouter()


@router.get("/health/")
async def health_check():
    """
    Проверка работоспособности сервиса.
    """
    return {"status": "ok", "service": "vspomin.ai"}



@router.get("/ready/")
def readiness(request: Request):
    """Probe the application schema without exposing records or database errors."""
    from fastapi.responses import JSONResponse
    from sqlalchemy import select
    from app.db import SessionLocal
    from app.models import Memorial, User
    headers = {"Cache-Control": "no-store"}
    try:
        with SessionLocal() as db:
            from app.models import Memory
            task = getattr(request.app.state, "memory_index", None)
            if task is not None and task.done():
                return JSONResponse({"status": "unavailable"}, status_code=503, headers=headers)
            db.execute(select(Memory.embedding_job).limit(1)).first()
            for model in (User, Memorial):
                db.execute(select(model.id).limit(1)).first()
    except Exception:
        return JSONResponse({"status": "unavailable"}, status_code=503, headers=headers)
    return JSONResponse({"status": "ok"}, headers=headers)


@router.get('/backup-status/')
def backup_status():
    import time
    from fastapi.responses import JSONResponse
    from app.services.snapshot import snapshot_dir
    directory = snapshot_dir()
    latest = max(directory.glob('vspomin-*.zip.age'), default=None) if directory else None
    status = 'disabled' if not directory else 'missing'
    if latest and latest.with_suffix('.age.sha256').is_file():
        status = 'ok' if time.time() - latest.stat().st_mtime < 36 * 3600 else 'stale'
    return JSONResponse({'status': status}, headers={'Cache-Control': 'no-store'},
                        status_code=200 if status == 'ok' else 503)
