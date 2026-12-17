"""
Health check endpoint.
"""
from fastapi import APIRouter

router = APIRouter()


@router.get("/health/")
async def health_check():
    """
    Проверка работоспособности сервиса.
    """
    return {"status": "ok", "service": "vspomin.ai"}



@router.get("/ready/")
def readiness():
    """Probe the application schema without exposing records or database errors."""
    from fastapi.responses import JSONResponse
    from sqlalchemy import select
    from app.db import SessionLocal
    from app.models import Memorial, User
    headers = {"Cache-Control": "no-store"}
    try:
        with SessionLocal() as db:
            for model in (User, Memorial):
                db.execute(select(model.id).limit(1)).first()
    except Exception:
        return JSONResponse({"status": "unavailable"}, status_code=503, headers=headers)
    return JSONResponse({"status": "ok"}, headers=headers)
