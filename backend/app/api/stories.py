"""Private story drafts. Audio never passes through a public media URL."""
from datetime import date, datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, defer

from app.auth import get_optional_authenticated_user, require_memorial_access
from app.db import get_db
from app.models import Memory, StoryDraft, StoryRecording, UserRole

router = APIRouter(prefix="/memorials/{memorial_id}", tags=["stories"])
PRIVATE = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}
TYPES = {"mp4": "audio/mp4", "webm": "audio/webm", "wav": "audio/wav",
         "ogg": "audio/ogg", "mp3": "audio/mpeg", "flac": "audio/flac"}
MAX_AUDIO = 25 * 1024 * 1024


def editor(memorial_id: int, db: Session = Depends(get_db), user=Depends(get_optional_authenticated_user)):
    if not user:
        raise HTTPException(401, "Sign in required")
    require_memorial_access(memorial_id, user, db, min_role=UserRole.EDITOR)
    return user


def read_audio(upload):
    data = upload.file.read(MAX_AUDIO + 1)
    if len(data) > MAX_AUDIO:
        raise HTTPException(413, "25 MB maximum")
    if data.startswith(b"RIFF") and data[8:12] == b"WAVE":
        ext = "wav"
    elif data[4:8] == b"ftyp":
        ext = "mp4"
    elif data.startswith(bytes.fromhex("1a45dfa3")):
        ext = "webm"
    elif data.startswith(b"OggS"):
        ext = "ogg"
    elif data.startswith(b"fLaC"):
        ext = "flac"
    elif data.startswith(b"ID3") or (len(data) > 2 and data[0] == 255 and data[1] & 224 == 224):
        ext = "mp3"
    else:
        raise HTTPException(415, "Unsupported audio format")
    return "voice." + ext, data


def draft_query(db, memorial_id, user):
    return db.query(StoryDraft).filter_by(memorial_id=memorial_id, user_id=user.id)


def current_draft(db, memorial_id, user, revision):
    row = draft_query(db, memorial_id, user).with_for_update().first()
    if (row.revision if row else "") != revision:
        raise HTTPException(409, "Draft changed on another device")
    return row


def describe(row):
    if not row:
        return None
    return {key: getattr(row, key) for key in
            ("revision", "title", "content", "event_date", "file_name", "transcribed", "updated_at")}


@router.get("/draft")
def load_draft(memorial_id: int, response: Response, db: Session = Depends(get_db), user=Depends(editor)):
    response.headers.update(PRIVATE)
    return describe(draft_query(db, memorial_id, user).options(defer(StoryDraft.recording)).first())


@router.put("/draft")
def save_draft(memorial_id: int, response: Response, revision: str = Form("", max_length=36),
               title: str = Form("", max_length=255), content: str = Form("", max_length=100000),
               event_date: str = Form("", max_length=10), transcribed: bool = Form(False),
               remove_audio: bool = Form(False), audio: UploadFile | None = File(None),
               db: Session = Depends(get_db), user=Depends(editor)):
    response.headers.update(PRIVATE)
    if event_date:
        try:
            date.fromisoformat(event_date)
        except ValueError:
            raise HTTPException(422, "Invalid date")
    audio_data = read_audio(audio) if audio else None
    row = current_draft(db, memorial_id, user, revision)
    if row is None:
        row = StoryDraft(memorial_id=memorial_id, user_id=user.id)
        db.add(row)
    if audio_data:
        row.file_name, row.recording = audio_data
    elif remove_audio:
        row.file_name = row.recording = None
    row.transcribed = bool(row.file_name and transcribed)
    row.title, row.content, row.event_date = title, content, event_date
    row.revision, row.updated_at = uuid4().hex, datetime.now(timezone.utc)
    result = describe(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Draft changed on another device")
    return result


@router.delete("/draft", status_code=204)
def discard_draft(memorial_id: int, revision: str, db: Session = Depends(get_db), user=Depends(editor)):
    row = current_draft(db, memorial_id, user, revision)
    if row:
        db.delete(row)
        db.commit()
    return Response(status_code=204)


def audio_response(row):
    if not row or not row.file_name:
        raise HTTPException(404, "Recording unavailable")
    return Response(row.recording, media_type=TYPES[row.file_name.split(".")[-1]],
                    headers={**PRIVATE, "Content-Disposition": f'inline; filename="{row.file_name}"'})


@router.get("/draft/audio")
def draft_audio(memorial_id: int, revision: str, db: Session = Depends(get_db), user=Depends(editor)):
    return audio_response(draft_query(db, memorial_id, user).filter_by(revision=revision).first())


@router.get("/memories/{memory_id}/original")
def original(memorial_id: int, memory_id: int, db: Session = Depends(get_db), user=Depends(editor)):
    memorial = require_memorial_access(memorial_id, user, db, min_role=UserRole.EDITOR)
    row = db.query(StoryRecording).join(Memory).filter(
        Memory.memorial_id == memorial_id, Memory.id == memory_id).first()
    if not row or user.id not in (memorial.owner_id, row.user_id):
        raise HTTPException(404, "Recording unavailable")
    return audio_response(row)


def mark_recordings(db, rows, user, memorial):
    if not user or not rows:
        return rows
    query = db.query(StoryRecording.memory_id).filter(StoryRecording.memory_id.in_([r.id for r in rows]))
    if user.id != memorial.owner_id:
        query = query.filter(StoryRecording.user_id == user.id)
    ids = {i for i, in query}
    for row in rows:
        row.has_original = row.id in ids
    return rows
