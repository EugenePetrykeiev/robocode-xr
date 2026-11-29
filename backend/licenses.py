import re
from calendar import monthrange
from datetime import date, datetime, timedelta
from typing import Literal
from uuid import UUID

from email_validator import EmailNotValidError, validate_email
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from psycopg import Connection, errors
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .auth import CurrentAdmin, Db, require_same_origin

Preset = Literal["10d", "1m", "3m", "6m", "1y", "2y", "3y", "perpetual"]
LicenseStatus = Literal["active", "expired", "revoked"]
MONTHS = {"1m": 1, "3m": 3, "6m": 6, "1y": 12, "2y": 24, "3y": 36}
ACTIVE_LICENSE = "l.archived_at IS NULL AND (l.expires_on IS NULL OR l.expires_on >= %(today)s)"


def normalize_teacher_email(value: str) -> str:
    try:
        return validate_email(value.strip(), check_deliverability=False).normalized.lower()
    except EmailNotValidError as exc:
        raise ValueError("Введіть коректну пошту викладача.") from exc


class LicenseInput(BaseModel):
    model_config = ConfigDict(extra="forbid", json_schema_extra={
        "oneOf": [
            {"required": ["expires_on"], "not": {"required": ["duration"]}},
            {"required": ["duration"], "not": {"required": ["expires_on"]},
             "properties": {"duration": {"type": "string"}}},
        ],
        "examples": [
            {"company": "Robocode Academy", "teacher_email": "teacher@example.com", "seats": 25, "duration": "3m"},
        ],
    })

    company: str = Field(min_length=1, max_length=50)
    teacher_email: str = Field(min_length=1, max_length=254)
    seats: int = Field(strict=True, ge=1, le=100)
    expires_on: date | None = Field(
        default=None, le=date(9998, 12, 31), description="Останній день дії. null означає безстрокову ліцензію."
    )
    duration: Preset | None = Field(default=None, description="Пресет тривалості від поточної дати.")

    @field_validator("company", "teacher_email", mode="before")
    @classmethod
    def trim(cls, value):
        if isinstance(value, str):
            if "\x00" in value:
                raise ValueError("Поле містить недопустимий символ.")
            return value.strip()
        return value

    @field_validator("teacher_email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return normalize_teacher_email(value)

    @field_validator("expires_on", mode="before")
    @classmethod
    def check_iso_date(cls, value):
        if value is not None and (not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value)):
            raise ValueError("Дата має бути у форматі РРРР-ММ-ДД.")
        return value

    @model_validator(mode="after")
    def check_term(self):
        has_date = "expires_on" in self.model_fields_set
        has_duration = "duration" in self.model_fields_set
        if has_date == has_duration or (has_duration and self.duration is None):
            raise ValueError("Укажіть expires_on або duration.")
        return self

    def expiry(self, today: date) -> date | None:
        if self.duration == "perpetual":
            return None
        if self.duration == "10d":
            return today + timedelta(days=10)
        if self.duration is not None:
            year, month = divmod(today.year * 12 + today.month - 1 + MONTHS[self.duration], 12)
            return date(year, month + 1, min(today.day, monthrange(year, month + 1)[1]))
        if self.expires_on is not None and self.expires_on < today:
            raise HTTPException(422, "Дата завершення має бути сьогодні або пізніше.")
        return self.expires_on


class License(BaseModel):
    uuid: UUID
    id: int
    company: str
    teacher_email: str
    seats: int
    expires_on: date | None
    created_at: datetime
    updated_at: datetime
    archived_at: datetime | None
    status: LicenseStatus


class LicenseEvent(BaseModel):
    action: Literal["created", "updated", "revoked"]
    actor_login: str
    occurred_at: datetime
    company: str
    teacher_email: str
    seats: int
    expires_on: date | None


class TrendPoint(BaseModel):
    date: date
    seats: int
    active_licenses: int


class Dashboard(BaseModel):
    today: date
    timezone: str
    active_licenses: int
    seats: int
    expiring_soon: int
    trend: list[TrendPoint]


LICENSE_VIEW = """
    SELECT id, uuid, company, teacher_email, seats, expires_on, created_at, updated_at,
           COALESCE(archived_at, CASE WHEN expires_on < %(today)s
               THEN timezone(%(tz)s, (expires_on + 1)::timestamp) END) AS archived_at,
           COALESCE(archive_reason,
               CASE WHEN expires_on < %(today)s THEN 'expired' ELSE 'active' END) AS status
    FROM licenses
"""

TREND = """
    WITH days AS (
        SELECT %(today)s::date - offset_days AS day
        FROM generate_series(0, %(days)s - 1) AS offsets(offset_days)
    ), cutoffs AS (
        SELECT day, CASE WHEN day = %(today)s THEN %(as_of)s
                         ELSE timezone(%(tz)s, (day + 1)::timestamp) END AS cutoff
        FROM days
    ), versions AS (
        SELECT license_id, seats, action, expires_on, occurred_at,
               lead(occurred_at) OVER (PARTITION BY license_id ORDER BY occurred_at, id) AS superseded_at
        FROM license_events
    )
    SELECT cutoffs.day AS date, COALESCE(sum(versions.seats), 0) AS seats,
           count(versions.license_id) AS active_licenses,
           count(*) FILTER (WHERE versions.expires_on <= cutoffs.day + 7) AS expiring_soon
    FROM cutoffs
    LEFT JOIN versions
      ON versions.occurred_at < cutoffs.cutoff
      AND (versions.superseded_at IS NULL OR versions.superseded_at >= cutoffs.cutoff)
      AND versions.action <> 'revoked'
      AND (versions.expires_on IS NULL OR versions.expires_on >= cutoffs.day)
    GROUP BY cutoffs.day
    ORDER BY cutoffs.day
"""

router = APIRouter(tags=["Ліцензії"])


def read_clock(db: Connection, request: Request):
    tz = request.app.state.settings.timezone
    now = db.execute("SELECT clock_timestamp() AS now").fetchone()["now"]
    return {"tz": tz.key, "today": now.astimezone(tz).date(), "as_of": now}


def lock_license_writes(db: Connection):
    db.execute("SELECT pg_advisory_xact_lock(751102)")


def prepare_write(db: Connection, request: Request):
    # The clock is read after acquiring the lock so writes around midnight
    # see the same ordering as their audit events.
    lock_license_writes(db)
    clock = read_clock(db, request)
    db.execute(
        """
        UPDATE licenses
        SET archived_at = timezone(%(tz)s, (expires_on + 1)::timestamp), archive_reason = 'expired'
        WHERE archived_at IS NULL AND expires_on < %(today)s
        """,
        clock,
    )
    return clock


def read_license(db: Connection, clock: dict, license_id: int):
    row = db.execute(LICENSE_VIEW + " WHERE id = %(id)s", {**clock, "id": license_id}).fetchone()
    if row is None:
        raise HTTPException(404, "Ліцензію не знайдено.")
    return row


def revoke_teacher_access(db: Connection, license_id: int):
    db.execute("UPDATE license_messages SET body='' WHERE license_id=%s AND kind='password_setup'", (license_id,))
    db.execute("DELETE FROM teacher_password_links WHERE license_id = %s", (license_id,))
    db.execute("DELETE FROM teacher_sessions WHERE license_id = %s", (license_id,))


def check_contact_conflict(db: Connection, email: str, exclude_id: int | None = None):
    row = db.execute(
        """SELECT id FROM licenses WHERE archived_at IS NULL AND id IS DISTINCT FROM %s
           AND (leader_email = %s OR recipient_email = %s OR teacher_email = %s) LIMIT 1""",
        (exclude_id, email, email, email),
    ).fetchone()
    if row:
        raise HTTPException(409, "Для цієї пошти вже існує активна ліцензія.")


def record_event(db: Connection, row: dict, action: str, admin_login: str, now: datetime, previous: dict | None = None):
    event = db.execute(
        """INSERT INTO license_events
            (license_id, action, actor_login, occurred_at, company, teacher_email, seats, expires_on)
        VALUES (%(id)s, %(action)s, %(actor)s, %(now)s, %(company)s, %(teacher_email)s, %(seats)s, %(expires_on)s)
        RETURNING id""",
        {**row, "action": action, "actor": admin_login, "now": now},
    ).fetchone()
    fields = ("company", "leader_name", "leader_email", "leader_phone", "countries",
              "recipient_name", "recipient_email", "teacher_email", "seats", "expires_on", "archived_at")
    changes = {}
    for field in fields:
        old = previous.get(field) if previous else None
        new = row.get(field)
        if old != new:
            changes[field] = {
                "old": old.isoformat() if isinstance(old, (date, datetime)) else old,
                "new": new.isoformat() if isinstance(new, (date, datetime)) else new,
            }
    db.execute(
        """INSERT INTO license_activity (license_id, actor_login, action, event_id, occurred_at, changes)
           VALUES (%s,%s,%s,%s,%s,%s)""",
        (row["id"], admin_login, action, event["id"], now, Jsonb(changes)),
    )


@router.get("/licenses")
def list_licenses(
    request: Request, db: Db, admin: CurrentAdmin, status: LicenseStatus | None = None,
) -> list[License]:
    return db.execute(
        f"""
        SELECT * FROM ({LICENSE_VIEW}) AS items
        WHERE %(status)s::text IS NULL OR status = %(status)s
        ORDER BY COALESCE(archived_at, created_at) DESC, id DESC
        """,
        {**read_clock(db, request), "status": status},
    ).fetchall()


@router.get("/licenses/{license_id}")
def get_license(license_id: int, request: Request, db: Db, admin: CurrentAdmin) -> License:
    return read_license(db, read_clock(db, request), license_id)


@router.post("/licenses", status_code=201, dependencies=[Depends(require_same_origin)])
def create_license(payload: LicenseInput, request: Request, db: Db, admin: CurrentAdmin) -> License:
    clock = prepare_write(db, request)
    now = clock["as_of"]
    check_contact_conflict(db, payload.teacher_email)
    try:
        row = db.execute(
            """
            INSERT INTO licenses (company, teacher_email, leader_email, seats, expires_on, created_at, updated_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            RETURNING *, 'active' AS status
            """,
            (payload.company, payload.teacher_email, payload.teacher_email, payload.seats, payload.expiry(clock["today"]), now, now),
        ).fetchone()
    except errors.UniqueViolation as exc:
        raise HTTPException(409, "Для цієї пошти вже існує активна ліцензія.") from exc
    record_event(db, row, "created", admin.login, now)
    db.commit()
    return row


@router.put("/licenses/{license_id}", dependencies=[Depends(require_same_origin)])
def update_license(
    license_id: int, payload: LicenseInput, request: Request, db: Db, admin: CurrentAdmin,
) -> License:
    clock = prepare_write(db, request)
    existing = read_license(db, clock, license_id)
    if existing["status"] != "active":
        raise HTTPException(409, "Редагувати можна лише активну ліцензію.")
    previous = db.execute("SELECT * FROM licenses WHERE id=%s", (license_id,)).fetchone()
    now = clock["as_of"]
    check_contact_conflict(db, payload.teacher_email, license_id)
    try:
        row = db.execute(
            """
            UPDATE licenses
            SET company = %s, teacher_email = %s,
                leader_email = CASE WHEN recipient_email IS NULL THEN %s ELSE leader_email END,
                recipient_email = CASE WHEN recipient_email IS NOT NULL THEN %s ELSE NULL END,
                seats = %s, expires_on = %s, updated_at = %s
            WHERE id = %s
            RETURNING *, 'active' AS status
            """,
            (payload.company, payload.teacher_email, payload.teacher_email, payload.teacher_email, payload.seats, payload.expiry(clock["today"]), now, license_id),
        ).fetchone()
    except errors.UniqueViolation as exc:
        raise HTTPException(409, "Для цієї пошти вже існує активна ліцензія.") from exc
    if existing["teacher_email"] != row["teacher_email"]:
        revoke_teacher_access(db, license_id)
    record_event(db, row, "updated", admin.login, now, previous)
    db.commit()
    return row


@router.post("/licenses/{license_id}/archive", dependencies=[Depends(require_same_origin)])
def archive_license(license_id: int, request: Request, db: Db, admin: CurrentAdmin) -> License:
    clock = prepare_write(db, request)
    existing = read_license(db, clock, license_id)
    if existing["status"] != "active":
        db.commit()
        return existing
    previous = db.execute("SELECT * FROM licenses WHERE id=%s", (license_id,)).fetchone()
    now = clock["as_of"]
    row = db.execute(
        """
        UPDATE licenses SET archived_at = %s, updated_at = %s, archive_reason = 'revoked'
        WHERE id = %s RETURNING *, 'revoked' AS status
        """,
        (now, now, license_id),
    ).fetchone()
    revoke_teacher_access(db, license_id)
    record_event(db, row, "revoked", admin.login, now, previous)
    db.commit()
    return row


@router.get("/licenses/{license_id}/history")
def license_history(license_id: int, db: Db, admin: CurrentAdmin) -> list[LicenseEvent]:
    if db.execute("SELECT 1 FROM licenses WHERE id = %s", (license_id,)).fetchone() is None:
        raise HTTPException(404, "Ліцензію не знайдено.")
    return db.execute(
        """
        SELECT action, actor_login, occurred_at, company, teacher_email, seats, expires_on
        FROM license_events WHERE license_id = %s ORDER BY occurred_at, id
        """,
        (license_id,),
    ).fetchall()


@router.get("/dashboard", tags=["Дашборд"])
def dashboard(
    request: Request, db: Db, admin: CurrentAdmin, days: int = Query(default=30, ge=2, le=90),
) -> Dashboard:
    clock = read_clock(db, request)
    trend = db.execute(TREND, {**clock, "days": days}).fetchall()
    return Dashboard(
        today=clock["today"],
        timezone=clock["tz"],
        active_licenses=trend[-1]["active_licenses"],
        seats=trend[-1]["seats"],
        expiring_soon=trend[-1]["expiring_soon"],
        trend=trend,
    )
