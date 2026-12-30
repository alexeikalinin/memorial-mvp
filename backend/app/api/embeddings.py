"""
API endpoints для управления embeddings воспоминаний.
"""
from fastapi import APIRouter, Depends, HTTPException, Header, status
from sqlalchemy.orm import Session
from typing import Optional

from app.config import settings
from app.db import get_db
from app.models import Memory, Memorial, UserRole
from app.auth import get_current_user, require_memorial_access
from app.services.ai_tasks import delete_memory_embedding
from app.services.memory_index import schedule

router = APIRouter(prefix="/embeddings", tags=["embeddings"])


def _require_admin_key(x_admin_key: Optional[str] = Header(default=None)):
    """Simple admin key check for maintenance endpoints."""
    valid = settings.ADMIN_SECRET_KEY or settings.SECRET_KEY
    if not x_admin_key or x_admin_key != valid:
        raise HTTPException(status_code=403, detail="Admin key required")


@router.post("/admin/rebuild-all")
async def admin_rebuild_all_embeddings(
    db: Session = Depends(get_db),
    _: None = Depends(_require_admin_key),
):
    """
    Admin: поставить в очередь одобренные воспоминания действующих архивов.
    Защищён заголовком X-Admin-Key: <SECRET_KEY>.
    """
    from app.models import User
    memories = db.query(Memory).join(Memorial, Memory.memorial_id == Memorial.id).join(
        User, Memorial.owner_id == User.id
    ).filter(Memory.status == "approved", User.is_demo.is_(False)).all()
    for memory in memories:
        schedule(memory)
    db.commit()
    return {"status": "queued", "total": len(memories), "queued": len(memories),
            "ok": 0, "failed": 0, "errors": []}


@router.post("/memories/{memory_id}/recreate")
async def recreate_memory_embedding(
    memory_id: int,
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
):
    """
    Пересоздать embedding для воспоминания.
    Полезно если embedding был удален или нужно обновить.
    """
    memory = db.query(Memory).filter(Memory.id == memory_id).first()
    if not memory:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Memory not found"
        )
    require_memorial_access(memory.memorial_id, user, db, min_role=UserRole.EDITOR)
    
    if memory.status != "approved":
        raise HTTPException(409, "Approve the memory before indexing it")
    task_id = schedule(memory)
    db.commit()
    return {
        "status": "queued",
        "task_id": task_id,
        "message": "Embedding recreation task queued"
    }


@router.post("/memorials/{memorial_id}/recreate-all")
async def recreate_all_memorial_embeddings(
    memorial_id: int,
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
):
    """
    Пересоздать embeddings для всех воспоминаний мемориала.
    """
    memorial = db.query(Memorial).filter(Memorial.id == memorial_id).first()
    if not memorial:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Memorial not found"
        )
    require_memorial_access(memorial_id, user, db, min_role=UserRole.EDITOR)
    
    memories = db.query(Memory).filter_by(memorial_id=memorial_id, status="approved").all()
    task_ids = [schedule(memory) for memory in memories]
    db.commit()
    return {
        "status": "queued",
        "memorial_id": memorial_id,
        "memories_count": len(memories),
        "task_ids": task_ids,
        "message": f"Queued {len(memories)} embedding recreation tasks"
    }


@router.delete("/memories/{memory_id}")
async def delete_memory_embedding_endpoint(
    memory_id: int,
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
):
    """
    Удалить embedding воспоминания из Pinecone.
    Само воспоминание в БД не удаляется.
    """
    memory = db.query(Memory).filter(Memory.id == memory_id).first()
    if not memory:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Memory not found"
        )
    require_memorial_access(memory.memorial_id, user, db, min_role=UserRole.EDITOR)
    
    if not memory.embedding_id and not memory.embedding_job:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Memory has no embedding"
        )
    
    success = await delete_memory_embedding(memory_id, memory.memorial_id)
    
    if success:
        # Очищаем embedding_id в БД
        memory.embedding_id = None
        memory.embedding_job = None
        db.commit()
        
        return {
            "status": "deleted",
            "message": "Embedding deleted successfully"
        }
    else:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to delete embedding"
        )


@router.get("/memorials/{memorial_id}/status")
async def get_embeddings_status(
    memorial_id: int,
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
):
    """
    Получить статус embeddings для мемориала.
    Показывает сколько воспоминаний имеют embeddings.
    """
    memorial = db.query(Memorial).filter(Memorial.id == memorial_id).first()
    if not memorial:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Memorial not found"
        )
    require_memorial_access(memorial_id, user, db, min_role=UserRole.EDITOR)
    
    memories = db.query(Memory).filter_by(memorial_id=memorial_id, status="approved").all()
    
    total = len(memories)
    with_embeddings = sum(1 for m in memories if m.embedding_id and not m.embedding_job)
    without_embeddings = total - with_embeddings
    
    return {
        "memorial_id": memorial_id,
        "total_memories": total,
        "pending": sum(1 for m in memories if m.embedding_job),
        "with_embeddings": with_embeddings,
        "without_embeddings": without_embeddings,
        "coverage_percent": round((with_embeddings / total * 100) if total > 0 else 0, 2)
    }

