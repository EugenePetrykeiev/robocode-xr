import json
import hashlib
import os
import secrets
import re
from datetime import date, datetime
from pathlib import Path
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from psycopg import Connection
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .auth import CurrentAdmin, Db, require_same_origin, token_hash
from .licenses import LicenseInput, Preset, normalize_teacher_email, prepare_write, read_clock, read_license, record_event, revoke_teacher_access

COUNTRIES = json.loads(Path(__file__).with_name("countries.json").read_text())
COUNTRY_CODES = {country["code"] for country in COUNTRIES}
router = APIRouter(tags=["Картки ліцензій"])


class CardInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    company: str = Field(min_length=1, max_length=50)
    leader_name: str = Field(min_length=1, max_length=150)
    leader_email: str = Field(min_length=1, max_length=254)
    leader_phone: str | None = Field(default=None, max_length=40)
    countries: list[str] = Field(min_length=1, max_length=249)
    recipient_name: str | None = Field(default=None, min_length=1, max_length=150)
    recipient_email: str | None = Field(default=None, min_length=1, max_length=254)
    seats: int = Field(strict=True, ge=1, le=100)
    expires_on: date | None = Field(default=None, le=date(9998, 12, 31))
    duration: Preset | None = None

    @field_validator("company", "leader_name", "leader_phone", "recipient_name", mode="before")
    @classmethod
    def trim(cls, value):
        if isinstance(value, str):
            if "\x00" in value:
                raise ValueError("Недопустимий символ.")
            return value.strip() or None
        return value

    @field_validator("leader_email", "recipient_email")
    @classmethod
    def email(cls, value):
        return normalize_teacher_email(value) if value is not None else None

    @field_validator("expires_on", mode="before")
    @classmethod
    def iso_expiry(cls, value):
        if value is not None and (not isinstance(value, str)
                                  or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value)):
            raise ValueError("Дата має бути у форматі РРРР-ММ-ДД.")
        return value

    @field_validator("countries")
    @classmethod
    def valid_countries(cls, value):
        if any(code not in COUNTRY_CODES for code in value) or len(set(value)) != len(value):
            raise ValueError("Оберіть країни за кодами ISO alpha-2 без повторень.")
        return value

    @model_validator(mode="after")
    def validate_fields(self):
        if (self.recipient_name is None) != (self.recipient_email is None):
            raise ValueError("Заповніть ім’я та пошту отримувача.")
        has_date = "expires_on" in self.model_fields_set
        has_duration = "duration" in self.model_fields_set
        if has_date == has_duration or (has_duration and self.duration is None):
            raise ValueError("Укажіть expires_on або duration.")
        return self

    def expiry(self, today):
        data = {"company": self.company, "teacher_email": self.leader_email, "seats": self.seats}
        if self.duration is not None:
            data["duration"] = self.duration
        else:
            data["expires_on"] = self.expires_on.isoformat() if self.expires_on else None
        return LicenseInput(**data).expiry(today)


class Card(BaseModel):
    id: int
    uuid: UUID
    company: str
    leader_name: str | None
    leader_email: str | None
    leader_phone: str | None
    countries: list[str] | None
    recipient_name: str | None
    recipient_email: str | None
    teacher_email: str
    seats: int
    expires_on: date | None
    created_at: datetime
    updated_at: datetime
    archived_at: datetime | None
    status: str


class Activity(BaseModel):
    action: str
    actor_login: str
    occurred_at: datetime
    changes: dict


def find_card(db: Connection, uuid: UUID, clock: dict):
    row = db.execute("SELECT id FROM licenses WHERE uuid = %s", (uuid,)).fetchone()
    if not row:
        raise HTTPException(404, "Ліцензію не знайдено.")
    license_row = read_license(db, clock, row["id"])
    details = db.execute(
        """SELECT leader_name, leader_email, leader_phone, countries, recipient_name, recipient_email
           FROM licenses WHERE id = %s""", (row["id"],)
    ).fetchone()
    return {**license_row, **details}


def conflicts(db, payload, exclude_id=None):
    for field in ("leader_email", "recipient_email"):
        value = getattr(payload, field)
        if not value:
            continue
        row = db.execute(
            """SELECT id FROM licenses WHERE archived_at IS NULL AND id IS DISTINCT FROM %s
               AND (leader_email = %s OR recipient_email = %s OR teacher_email = %s) LIMIT 1""",
            (exclude_id, value, value, value),
        ).fetchone()
        if row:
            raise HTTPException(409, detail={"field": field, "message": "Для цієї пошти вже існує активна ліцензія."})


def log_activity(db, row, admin, action, changes):
    db.execute(
        "INSERT INTO license_activity (license_id, actor_login, action, changes) VALUES (%s, %s, %s, %s)",
        (row["id"], admin, action, Jsonb(changes)),
    )


def simulate_messages(db, row, actor):
    db.execute("UPDATE license_messages SET body='' WHERE license_id=%s AND kind='password_setup'", (row["id"],))
    token = secrets.token_urlsafe(32)
    db.execute(
        """INSERT INTO teacher_password_links (license_id, token_hash, email, expires_at)
           VALUES (%s, %s, %s, clock_timestamp() + interval '24 hours')
           ON CONFLICT (license_id) DO UPDATE SET token_hash = EXCLUDED.token_hash,
           email = EXCLUDED.email, expires_at = EXCLUDED.expires_at""",
        (row["id"], token_hash(token), row["teacher_email"]),
    )
    messages = [(row["teacher_email"], "password_setup", "/teacher/#setup/" + token)]
    if row["leader_email"] != row["teacher_email"]:
        messages.append((row["leader_email"], "license_assigned",
                         "Ліцензію призначено на " + row["teacher_email"]))
    failed_recipients = {
        address.strip().lower() for address in os.getenv("LOCAL_MAIL_FAIL_FIRST_RECIPIENTS", "").split(",")
        if address.strip()
    }
    for email, kind, body in messages:
        failure = email in failed_recipients
        status = "failed" if failure else "sent"
        error = "Імітований збій локальної доставки." if failure else None
        message = db.execute(
            """INSERT INTO license_messages (license_id, email, kind, status, error, body)
               VALUES (%s, %s, %s, %s, %s, %s) RETURNING id""",
            (row["id"], email, kind, status, error, body),
        ).fetchone()
        log_activity(db, row, actor, "message_" + status, {
            "message_id": message["id"], "email": email, "kind": kind,
            "status": status, "error": error,
        })


@router.get("/countries")
def countries(admin: CurrentAdmin) -> list[dict[str, str]]:
    return COUNTRIES


@router.get("/license-cards/{card_uuid}")
def get_card(card_uuid: UUID, request: Request, db: Db, admin: CurrentAdmin) -> Card:
    return find_card(db, card_uuid, read_clock(db, request))


@router.post("/license-cards", status_code=201, dependencies=[Depends(require_same_origin)])
def create_card(
    payload: CardInput, request: Request, db: Db, admin: CurrentAdmin,
    idempotency_key: Annotated[UUID | None, Header()] = None,
) -> Card:
    clock = prepare_write(db, request)
    fingerprint = hashlib.sha256(payload.model_dump_json(exclude_unset=True).encode()).hexdigest()
    if idempotency_key:
        saved = db.execute(
            "SELECT payload_hash, license_id FROM license_card_requests WHERE request_key=%s",
            (idempotency_key,),
        ).fetchone()
        if saved:
            if saved["payload_hash"] != fingerprint:
                raise HTTPException(409, "Ключ запиту вже використаний для інших даних.")
            card_uuid = db.execute("SELECT uuid FROM licenses WHERE id=%s", (saved["license_id"],)).fetchone()["uuid"]
            return find_card(db, card_uuid, clock)
    conflicts(db, payload)
    now = clock["as_of"]
    expiry = payload.expiry(clock["today"])
    teacher_email = payload.recipient_email or payload.leader_email
    row = db.execute(
        """INSERT INTO licenses (company, leader_name, leader_email, leader_phone, countries,
           recipient_name, recipient_email, teacher_email, seats, expires_on, created_at, updated_at)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *""",
        (payload.company, payload.leader_name, payload.leader_email, payload.leader_phone,
         payload.countries, payload.recipient_name, payload.recipient_email, teacher_email,
         payload.seats, expiry, now, now),
    ).fetchone()
    record_event(db, row, "created", admin.login, now)
    simulate_messages(db, row, admin.login)
    if idempotency_key:
        db.execute("INSERT INTO license_card_requests (request_key, payload_hash, license_id) VALUES (%s,%s,%s)",
                   (idempotency_key, fingerprint, row["id"]))
    db.commit()
    return find_card(db, row["uuid"], clock)


@router.put("/license-cards/{card_uuid}", dependencies=[Depends(require_same_origin)])
def update_card(card_uuid: UUID, payload: CardInput, request: Request, db: Db, admin: CurrentAdmin) -> Card:
    clock = prepare_write(db, request)
    old = find_card(db, card_uuid, clock)
    if old["status"] != "active":
        raise HTTPException(409, "Редагувати можна лише активну ліцензію.")
    conflicts(db, payload, old["id"])
    expiry = payload.expiry(clock["today"])
    teacher_email = payload.recipient_email or payload.leader_email
    row = db.execute(
        """UPDATE licenses SET company=%s, leader_name=%s, leader_email=%s, leader_phone=%s,
           countries=%s, recipient_name=%s, recipient_email=%s, teacher_email=%s,
           seats=%s, expires_on=%s, updated_at=%s WHERE id=%s RETURNING *""",
        (payload.company, payload.leader_name, payload.leader_email, payload.leader_phone,
         payload.countries, payload.recipient_name, payload.recipient_email, teacher_email,
         payload.seats, expiry, clock["as_of"], old["id"]),
    ).fetchone()
    if old["teacher_email"] != teacher_email:
        revoke_teacher_access(db, old["id"])
    record_event(db, row, "updated", admin.login, clock["as_of"], old)
    if old["teacher_email"] != teacher_email:
        simulate_messages(db, row, admin.login)
    db.commit()
    return find_card(db, card_uuid, clock)


@router.get("/license-cards/{card_uuid}/activity")
def activity(card_uuid: UUID, request: Request, db: Db, admin: CurrentAdmin) -> list[Activity]:
    row = find_card(db, card_uuid, read_clock(db, request))
    return db.execute(
        """SELECT action, actor_login, occurred_at, changes FROM (
             SELECT action, actor_login, occurred_at, changes, id AS sort_id
               FROM license_activity WHERE license_id = %s
             UNION ALL
             SELECT e.action, e.actor_login, e.occurred_at,
                    jsonb_build_object('company', e.company, 'teacher_email', e.teacher_email,
                                       'seats', e.seats, 'expires_on', e.expires_on),
                    e.id AS sort_id
               FROM license_events e
               WHERE e.license_id = %s AND NOT EXISTS (
                   SELECT 1 FROM license_activity a
                   WHERE a.event_id=e.id
               )
           ) timeline ORDER BY occurred_at, sort_id""", (row["id"], row["id"])
    ).fetchall()


def visible_message(message: dict, card: dict, db: Connection, clock: dict) -> dict:
    result = {key: value for key, value in message.items() if key != "license_id"}
    if message["status"] != "sent":
        result["body"] = None
    elif message["kind"] == "password_setup":
        link = db.execute(
            "SELECT token_hash, email, expires_at FROM teacher_password_links WHERE license_id=%s",
            (card["id"],),
        ).fetchone()
        body = message["body"]
        token = body.removeprefix("/teacher/#setup/")
        if (card["status"] != "active" or not link or link["email"] != card["teacher_email"]
                or message["email"] != link["email"] or link["expires_at"] <= clock["as_of"]
                or not body.startswith("/teacher/#setup/") or link["token_hash"] != token_hash(token)):
            result["body"] = None
    return result


@router.get("/license-cards/{card_uuid}/messages")
def messages(card_uuid: UUID, request: Request, db: Db, admin: CurrentAdmin) -> list[dict]:
    clock = read_clock(db, request)
    card = find_card(db, card_uuid, clock)
    rows = db.execute(
        """SELECT id, email, kind, status, created_at, error, body FROM license_messages
           WHERE license_id=%s ORDER BY id""", (card["id"],)
    ).fetchall()
    return [visible_message(message, card, db, clock) for message in rows]


@router.post("/license-cards/{card_uuid}/messages/{message_id}/retry", dependencies=[Depends(require_same_origin)])
def retry_message(card_uuid: UUID, message_id: int, request: Request, db: Db, admin: CurrentAdmin) -> dict:
    clock = prepare_write(db, request)
    card = find_card(db, card_uuid, clock)
    message = db.execute(
        """SELECT id, license_id, email, kind, status, created_at, error, body
           FROM license_messages WHERE id=%s AND license_id=%s FOR UPDATE""",
        (message_id, card["id"]),
    ).fetchone()
    if not message:
        raise HTTPException(404, "Повідомлення не знайдено.")
    if message["status"] == "sent":
        return visible_message(message, card, db, clock)
    if card["status"] != "active":
        raise HTTPException(409, "Ліцензія вже не активна.")
    expected = card["teacher_email"] if message["kind"] == "password_setup" else card["leader_email"]
    if message["email"] != expected:
        raise HTTPException(409, "Адреса отримувача змінилася. Створіть нове повідомлення.")

    body = message["body"]
    if message["kind"] == "password_setup":
        token = body.removeprefix("/teacher/#setup/")
        link = db.execute(
            "SELECT token_hash, email, expires_at FROM teacher_password_links WHERE license_id=%s",
            (card["id"],),
        ).fetchone()
        if not link or link["email"] != expected or link["token_hash"] != token_hash(token):
            raise HTTPException(409, "Посилання замінене або вже використане.")
        if link["expires_at"] <= clock["as_of"]:
            token = secrets.token_urlsafe(32)
            body = "/teacher/#setup/" + token
            db.execute(
                """UPDATE teacher_password_links SET token_hash=%s,
                   expires_at=clock_timestamp()+interval '24 hours' WHERE license_id=%s""",
                (token_hash(token), card["id"]),
            )

    result = db.execute(
        """UPDATE license_messages SET status='sent', error=NULL, body=%s
           WHERE id=%s RETURNING id, email, kind, status, created_at, error, body""",
        (body, message_id),
    ).fetchone()
    log_activity(db, card, admin.login, "message_sent", {
        "message_id": message_id, "email": message["email"], "kind": message["kind"],
        "status": "sent", "error": None,
    })
    db.commit()
    return result
