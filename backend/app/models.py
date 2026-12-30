"""
SQLAlchemy модели для базы данных.
"""
from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey, Enum, Boolean, UniqueConstraint, JSON, Index, LargeBinary
from sqlalchemy.types import TypeDecorator
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
import enum
from app.db import Base


class MediaType(str, enum.Enum):
    """Типы медиа-файлов."""
    PHOTO = "photo"
    VIDEO = "video"
    AUDIO = "audio"
    DOCUMENT = "document"


class UserRole(str, enum.Enum):
    """Роли пользователей для доступа к мемориалу."""
    OWNER = "owner"
    EDITOR = "editor"
    VIEWER = "viewer"


class SubscriptionPlan(str, enum.Enum):
    """Тарифный план пользователя."""
    FREE = "free"
    PLUS = "plus"
    PRO = "pro"
    LIFETIME = "lifetime"
    LIFETIME_PRO = "lifetime_pro"


class User(Base):
    """Модель пользователя."""
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    username = Column(String(100), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=True)  # nullable для Google-only юзеров
    full_name = Column(String(255), nullable=True)
    google_id = Column(String(255), unique=True, nullable=True, index=True)
    avatar_url = Column(String(500), nullable=True)
    is_active = Column(Boolean, default=True)
    is_admin = Column(Boolean, default=False, nullable=False, server_default="false")
    is_demo = Column(Boolean, default=False, nullable=False, server_default="false")  # Demo/seed accounts bypass all billing limits
    intro_seen = Column(Boolean, default=False, nullable=False, server_default="false")
    # Email verification
    email_verified = Column(Boolean, default=False, nullable=False, server_default="false")
    verification_token = Column(String(64), nullable=True, index=True)
    verification_token_expires = Column(DateTime(timezone=True), nullable=True)
    # Password reset
    password_reset_token = Column(String(64), nullable=True, index=True)
    password_reset_token_expires = Column(DateTime(timezone=True), nullable=True)
    # JWT-токены с iat раньше этого момента считаются недействительными (выставляется при смене пароля)
    tokens_invalid_before = Column(DateTime(timezone=True), nullable=True)
    # Subscription / billing
    subscription_plan = Column(String(20), default="free", nullable=False, server_default="free")
    plan_expires_at = Column(DateTime(timezone=True), nullable=True)        # None = free or lifetime (no expiry)
    lifetime_memorial_id = Column(Integer, nullable=True)                   # Locked memorial for lifetime/lifetime_pro plan
    extra_memorials = Column(Integer, default=0, nullable=False, server_default="0")         # Add-on: bought extra memorial slots
    live_sessions_remaining = Column(Integer, default=0, nullable=False, server_default="0") # Lifetime Pro: pre-paid session pool
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    @property
    def is_service_owner(self):
        from app.config import settings
        return bool(self.email_verified and self.email and self.email.strip().lower() == settings.SERVICE_OWNER_EMAIL.strip().lower())

    # Связи
    memorials = relationship("Memorial", back_populates="owner", cascade="all, delete-orphan")
    memorial_access = relationship("MemorialAccess", foreign_keys="MemorialAccess.user_id", back_populates="user")


class Memorial(Base):
    """Модель мемориала (страница памяти о человеке)."""
    __tablename__ = "memorials"
    
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False, index=True)
    gender = Column(String(20), nullable=True)
    maiden_name = Column(String(255), nullable=True)
    description = Column(Text, nullable=True)
    birth_date = Column(DateTime(timezone=True), nullable=True)
    death_date = Column(DateTime(timezone=True), nullable=True)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    is_public = Column(Boolean, default=False)
    voice_id = Column(String(255), nullable=True)  # ID кастомного голоса (формат зависит от voice_provider)
    voice_tts_model = Column(String(30), nullable=True)
    voice_provider = Column(String(20), nullable=True)  # 'elevenlabs' | 'fish_audio' — кто создал voice_id
    voice_gender = Column(String(20), nullable=True)  # 'male' | 'female' — для выбора голоса по полу, если нет клона
    cover_photo_id = Column(Integer, ForeignKey("media.id"), nullable=True)  # ID фото обложки
    language = Column(String(5), default="ru", nullable=False, server_default="ru")  # "ru" | "en"
    portrait_settings = Column(JSON, nullable=True)  # cover crop + optional independent avatar source/crop
    appearance_settings = Column(JSON, nullable=True)  # memorial quote, flowers and candle style
    tree_layout_json = Column(JSON, nullable=True)  # {"nodePositions": {"memId": {"x": 0, "y": 0}}, "version": 1}
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    
    # Связи
    owner = relationship("User", back_populates="memorials")
    media = relationship(
        "Media",
        foreign_keys="[Media.memorial_id]",
        back_populates="memorial",
        cascade="all, delete-orphan",
    )
    memories = relationship("Memory", back_populates="memorial", cascade="all, delete-orphan")
    relationships_from = relationship("FamilyRelationship", foreign_keys="FamilyRelationship.memorial_id", back_populates="memorial", cascade="all, delete-orphan")
    relationships_to = relationship("FamilyRelationship", foreign_keys="FamilyRelationship.related_memorial_id", back_populates="related_memorial", cascade="all, delete-orphan")
    invites = relationship("MemorialInvite", back_populates="memorial", cascade="all, delete-orphan")
    access_entries = relationship("MemorialAccess", back_populates="memorial", cascade="all, delete-orphan")
    access_requests = relationship("AccessRequest", back_populates="memorial", cascade="all, delete-orphan")
    guest_chat_usage = relationship("GuestChatUsage", cascade="all, delete-orphan")
    answer_cache = relationship("AvatarAnswerCache", cascade="all, delete-orphan")


class Media(Base):
    """Модель медиа-файла (фото, видео, аудио)."""
    __tablename__ = "media"
    
    id = Column(Integer, primary_key=True, index=True)
    memorial_id = Column(Integer, ForeignKey("memorials.id"), nullable=False, index=True)
    file_path = Column(String(500), nullable=False)  # Локальный путь или S3 ключ
    file_url = Column(String(1000), nullable=True)  # Публичный URL
    file_name = Column(String(255), nullable=False)
    file_size = Column(Integer, nullable=True)  # Размер в байтах
    mime_type = Column(String(100), nullable=True)
    media_type = Column(Enum(MediaType), nullable=False, index=True)
    thumbnail_path = Column(String(500), nullable=True)  # Путь к миниатюре
    is_animated = Column(Boolean, default=False)  # Флаг для оживленных фото
    animation_task_id = Column(String(255), nullable=True)  # ID задачи анимации
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    
    # Связи
    memorial = relationship(
        "Memorial",
        foreign_keys="[Media.memorial_id]",
        back_populates="media",
    )


class Memory(Base):
    """Модель воспоминания (текстовый фрагмент для RAG)."""
    __tablename__ = "memories"

    id = Column(Integer, primary_key=True, index=True)
    memorial_id = Column(Integer, ForeignKey("memorials.id"), nullable=False, index=True)
    title = Column(String(255), nullable=True)
    content = Column(Text, nullable=False)  # Текст воспоминания
    embedding_id = Column(String(255), nullable=True)
    embedding_job = Column(String(32), nullable=True)  # Pending revision, committed with the text
    source = Column(String(100), nullable=True)  # Источник: "user", "document", "transcription", "public"
    event_date = Column(DateTime(timezone=True), nullable=True)  # Дата события в воспоминании
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    # Moderation: 'approved' (default for owner/editor) or 'pending' (public submissions)
    status = Column(String(20), nullable=False, server_default='approved', default='approved', index=True)
    contributor_name = Column(String(255), nullable=True)  # Name for anonymous contributors

    # Связи
    memorial = relationship("Memorial", back_populates="memories")


class RelationshipType(str, enum.Enum):
    """Типы семейных связей."""
    PARENT          = "parent"           # Биологический родитель
    CHILD           = "child"            # Биологический ребёнок
    SPOUSE          = "spouse"           # Супруг/супруга (в браке)
    SIBLING         = "sibling"          # Родной брат/сестра
    STEP_PARENT     = "step_parent"      # Отчим/мачеха
    STEP_CHILD      = "step_child"       # Пасынок/падчерица
    ADOPTIVE_PARENT = "adoptive_parent"  # Усыновитель/удочеритель
    ADOPTIVE_CHILD  = "adoptive_child"   # Усыновлённый/удочерённая
    HALF_SIBLING    = "half_sibling"     # Единокровный/единоутробный брат/сестра
    PARTNER         = "partner"          # Гражданский партнёр (без брака)
    EX_SPOUSE       = "ex_spouse"        # Бывший супруг/супруга
    CUSTOM          = "custom"           # Произвольная связь (задаётся вручную)


class RelationshipTypeColumn(TypeDecorator):
    """
    Хранит строку .value в БД. Читает и нижний регистр (seed, API), и легаси-имена SQLAlchemy Enum (PARENT).
    """
    impl = String(32)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if isinstance(value, RelationshipType):
            return value.value
        return str(value)

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        s = str(value).strip()
        try:
            return RelationshipType(s)
        except ValueError:
            pass
        key = s.upper()
        if key in RelationshipType.__members__:
            return RelationshipType[key]
        raise ValueError(f"Unknown relationship_type in DB: {value!r}")


class FamilyRelationship(Base):
    """Модель семейной связи между мемориалами."""
    __tablename__ = "family_relationships"
    
    id = Column(Integer, primary_key=True, index=True)
    memorial_id = Column(Integer, ForeignKey("memorials.id"), nullable=False, index=True)
    related_memorial_id = Column(Integer, ForeignKey("memorials.id"), nullable=False, index=True)
    relationship_type = Column(RelationshipTypeColumn(), nullable=False, index=True)
    custom_label = Column(String(100), nullable=True)  # Заполняется только для CUSTOM типа
    notes = Column(Text, nullable=True)  # Дополнительные заметки о связи
    nickname_for_visitor = Column(String(100), nullable=True)  # Как аватар обращался к владельцу (напр. «Лёшик»)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    
    # Связи
    memorial = relationship("Memorial", foreign_keys=[memorial_id], back_populates="relationships_from")
    related_memorial = relationship("Memorial", foreign_keys=[related_memorial_id], back_populates="relationships_to")
    
    # Уникальность: одна связь одного типа между двумя мемориалами
    __table_args__ = (
        UniqueConstraint('memorial_id', 'related_memorial_id', 'relationship_type', name='uq_relationship'),
        Index('ix_family_rel_memorial_type', 'memorial_id', 'relationship_type'),
    )


class MemorialInvite(Base):
    """Инвайт-токен для доступа родственников к мемориалу без регистрации."""
    __tablename__ = "memorial_invites"

    id = Column(Integer, primary_key=True)
    memorial_id = Column(Integer, ForeignKey("memorials.id"), nullable=False)
    token = Column(String(64), unique=True, nullable=False, index=True)
    label = Column(String(100), nullable=True)  # "Папа", "Тётя Маша"
    permissions = Column(JSON, default={"add_memories": True, "chat": True, "view_media": True})
    expires_at = Column(DateTime(timezone=True), nullable=True)  # None = бессрочный
    uses_count = Column(Integer, default=0)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    memorial = relationship("Memorial", back_populates="invites")


class AccessRequestStatus(str, enum.Enum):
    """Статус запроса доступа к мемориалу."""
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


class AccessRequest(Base):
    """Запрос пользователя на получение доступа к мемориалу."""
    __tablename__ = "access_requests"

    id             = Column(Integer, primary_key=True, index=True)
    memorial_id    = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id        = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    requested_role = Column(Enum(UserRole), default=UserRole.VIEWER, nullable=False)
    message        = Column(Text, nullable=True)
    status         = Column(Enum(AccessRequestStatus), default=AccessRequestStatus.PENDING, nullable=False, index=True)
    reviewed_by    = Column(Integer, ForeignKey("users.id"), nullable=True)
    reviewed_at    = Column(DateTime(timezone=True), nullable=True)
    created_at     = Column(DateTime(timezone=True), server_default=func.now())

    memorial = relationship("Memorial", back_populates="access_requests")
    user     = relationship("User", foreign_keys=[user_id])
    reviewer = relationship("User", foreign_keys=[reviewed_by])

    __table_args__ = (
        UniqueConstraint("memorial_id", "user_id", name="uq_access_request"),
    )


class MemorialAccess(Base):
    """Доступ пользователя к мемориалу с определённой ролью."""
    __tablename__ = "memorial_access"

    id          = Column(Integer, primary_key=True, index=True)
    memorial_id = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id     = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    chat_mode = Column(String(12), nullable=True)
    chat_nickname = Column(String(48), nullable=True)
    chat_relation = Column(String(24), nullable=True)  # Explicitly confirmed by the memorial owner.
    role        = Column(Enum(UserRole), nullable=False)   # OWNER | EDITOR | VIEWER
    granted_by  = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at  = Column(DateTime(timezone=True), server_default=func.now())

    memorial = relationship("Memorial", back_populates="access_entries")
    user     = relationship("User", foreign_keys=[user_id], back_populates="memorial_access")
    granter  = relationship("User", foreign_keys=[granted_by])

    __table_args__ = (
        UniqueConstraint("memorial_id", "user_id", name="uq_memorial_access"),
    )


class WaitlistSignup(Base):
    """Email для уведомления о запуске полного функционала (лендинг / waitlist)."""
    __tablename__ = "waitlist_signups"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    source = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class UserUsage(Base):
    """Счётчики использования AI-фич пользователем за расчётный период (месяц)."""
    __tablename__ = "user_usage"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    period = Column(String(7), nullable=False)  # "2026-04" — год-месяц UTC
    chat_messages = Column(Integer, default=0, nullable=False)
    animations = Column(Integer, default=0, nullable=False)
    live_sessions = Column(Integer, default=0, nullable=False, server_default="0")  # Pro: monthly live-avatar session counter
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    user = relationship("User")

    __table_args__ = (
        UniqueConstraint("user_id", "period", name="uq_user_usage_period"),
        Index("ix_user_usage_user_period", "user_id", "period"),
    )



class GuestChatUsage(Base):
    """Trial usage for a browser identity and memorial; shared by QR/invite."""
    __tablename__ = "guest_chat_usage"
    id = Column(Integer, primary_key=True)
    guest_id = Column(String(64), nullable=False)
    memorial_id = Column(Integer, ForeignKey("memorials.id"), nullable=False)
    chat_messages = Column(Integer, nullable=False, default=0)
    __table_args__ = (UniqueConstraint("guest_id", "memorial_id"),)


class FamilyLinkPrivacy(Base):
    """Visibility belongs to a pair of pages, independently of page visibility.

    A separate table lets existing SQLite/Postgres installations adopt this feature
    via create_all without altering the historical family_relationships table.
    """
    __tablename__ = "family_link_privacy"
    id = Column(Integer, primary_key=True)
    memorial_low = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), nullable=False)
    memorial_high = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), nullable=False)
    is_public = Column(Boolean, default=False, nullable=False)
    __table_args__ = (UniqueConstraint("memorial_low", "memorial_high", name="uq_family_link_privacy"),)


class FamilyLinkRequest(Base):
    __tablename__ = "family_link_requests"
    id = Column(Integer, primary_key=True)
    memorial_id = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), nullable=False, index=True)
    related_memorial_id = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), nullable=False, index=True)
    requester_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    source_owner_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    target_owner_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    relationship_type = Column(RelationshipTypeColumn(), nullable=False)
    custom_label = Column(String(100))
    notes = Column(Text)
    nickname_for_visitor = Column(String(100))
    is_public = Column(Boolean, default=False, nullable=False)
    status = Column(String(20), default="pending", nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    reviewed_at = Column(DateTime(timezone=True))
    reviewed_by = Column(Integer, ForeignKey("users.id"))


class OwnershipTransfer(Base):
    __tablename__ = "memorial_ownership_transfers"
    id = Column(Integer, primary_key=True)
    memorial_id = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), nullable=False, index=True)
    from_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    to_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    keep_editor = Column(Boolean, default=True, nullable=False)
    status = Column(String(20), default="pending", nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    reviewed_at = Column(DateTime(timezone=True))


class MemorialAccessEvent(Base):
    __tablename__ = "memorial_access_events"
    id = Column(Integer, primary_key=True)
    memorial_id = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), nullable=False, index=True)
    actor_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    target_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    action = Column(String(40), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class MemorialSign(Base):
    """A visitor's temporary gesture; history remains after its 24-hour expiry."""
    __tablename__ = 'memorial_signs'
    id = Column(Integer, primary_key=True)
    memorial_id = Column(Integer, ForeignKey('memorials.id', ondelete='CASCADE'), nullable=False, index=True)
    visitor_key = Column(String(64), nullable=False, index=True)
    kind = Column(String(10), nullable=False)
    variant = Column(String(30), nullable=False)
    display_name = Column(String(80), nullable=False, default='')
    comment = Column(String(500), nullable=True)
    flower_type = Column(String(30), nullable=True)
    flower_color = Column(String(20), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False, index=True)


class MemorialVoice(Base):
    """Saved clone candidates. Selection remains on Memorial for legacy TTS clients."""
    __tablename__ = 'memorial_voices'
    __table_args__ = (UniqueConstraint('memorial_id', 'request_hash', name='uq_memorial_voice_request'),)
    id = Column(Integer, primary_key=True)
    memorial_id = Column(Integer, ForeignKey('memorials.id', ondelete='CASCADE'), nullable=False, index=True)
    name = Column(String(255), nullable=False)
    provider = Column(String(20), nullable=False)
    voice_id = Column(String(255), nullable=True)
    request_hash = Column(String(64), nullable=True)
    state = Column(String(20), nullable=False, default='pending')
    preview_cache = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class MemoryAudioReply(Base):
    """Owner-supplied recording used verbatim for a particular saved speech."""
    __tablename__ = "memory_audio_replies"

    memory_id = Column(Integer, ForeignKey("memories.id", ondelete="CASCADE"), primary_key=True)
    audio_data = Column(LargeBinary, nullable=False)
    file_name = Column(String(255), nullable=False)
    mime_type = Column(String(100), nullable=False, default="audio/mpeg")
    sha256 = Column(String(64), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class AvatarAnswerCache(Base):
    """Owner-scoped generated answers; never used as RAG evidence."""
    __tablename__ = "avatar_answer_cache"
    id = Column(Integer, primary_key=True)
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    memorial_id = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), nullable=False, index=True)
    cache_key = Column(String(64), nullable=False, unique=True)
    question = Column(Text, nullable=False)
    response = Column(JSON, nullable=False)
    speech_markup = Column(JSON, nullable=False, default=dict)
    audio_variants = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


# Supabase's HTTP data API must never expose generated private answers.
from sqlalchemy import event, DDL

event.listen(AvatarAnswerCache.__table__, "after_create", DDL(
    "ALTER TABLE avatar_answer_cache ENABLE ROW LEVEL SECURITY"
).execute_if(dialect="postgresql"))


class FeaturedAvatarAnswer(Base):
    """Explicitly owner-published guest examples; private cache stays private."""
    __tablename__ = "featured_avatar_answers"
    id = Column(Integer, primary_key=True)
    memorial_id = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), nullable=False, index=True)
    cache_id = Column(Integer, ForeignKey("avatar_answer_cache.id", ondelete="CASCADE"), nullable=False, unique=True)
    revision = Column(String(64), nullable=False)
    position = Column(Integer, nullable=False, default=0)
    audio_variant = Column(String(64), nullable=True)


event.listen(FeaturedAvatarAnswer.__table__, "after_create", DDL(
    "ALTER TABLE featured_avatar_answers ENABLE ROW LEVEL SECURITY"
).execute_if(dialect="postgresql"))


class StoryDraft(Base):
    """One private working copy per author and memorial."""
    __tablename__ = "story_drafts"
    __table_args__ = (UniqueConstraint("user_id", "memorial_id"),)
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    memorial_id = Column(Integer, ForeignKey("memorials.id", ondelete="CASCADE"), nullable=False)
    revision = Column(String(36), nullable=False)
    title = Column(String(255), nullable=False)
    content = Column(Text, nullable=False)
    event_date = Column(String(10), nullable=False)
    file_name = Column(String(64))
    recording = Column(LargeBinary)
    transcribed = Column(Boolean, nullable=False, default=False)
    updated_at = Column(DateTime(timezone=True), nullable=False)


class StoryRecording(Base):
    __tablename__ = "story_recordings"
    memory_id = Column(Integer, ForeignKey("memories.id", ondelete="CASCADE"), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))
    file_name = Column(String(64), nullable=False)
    recording = Column(LargeBinary, nullable=False)


class RelativeCard(Base):
    """Owner-private genealogy record, without memorial features or billing."""
    __tablename__ = "relative_cards"
    __table_args__ = {"sqlite_autoincrement": True}
    id = Column(Integer, primary_key=True)
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name = Column(String(255), nullable=False)
    gender = Column(String(20))
    birth_date = Column(DateTime)
    death_date = Column(DateTime)
    is_living = Column(Boolean, nullable=False, default=False)


class CardLink(Base):
    """Signed endpoints. Positive IDs are memorials, negative IDs are cards."""
    __tablename__ = "relative_card_links"
    id = Column(Integer, primary_key=True)
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    source = Column(Integer, nullable=False, index=True)
    target = Column(Integer, nullable=False, index=True)
    kind = Column(String(32), nullable=False)
    label = Column(String(100))
