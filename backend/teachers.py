import secrets
from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import APIKeyCookie
from pydantic import BaseModel, Field, SecretStr, field_validator, model_validator

from .auth import CurrentAdmin, Db, REMEMBER_DAYS, SESSION_HOURS, password_matches, passwords, require_same_origin, token_hash
from .licenses import ACTIVE_LICENSE, lock_license_writes, normalize_teacher_email, read_clock, read_license

COOKIE_NAME = "rx_teacher_session"
COOKIE_PATH = "/api/v1/teacher"
TOKEN_PATTERN = r"^[A-Za-z0-9_-]{43}$"
UNKNOWN_ACCOUNT_HASH = passwords.hash(secrets.token_urlsafe(32))
session_cookie = APIKeyCookie(name=COOKIE_NAME, auto_error=False, scheme_name="TeacherSession")
SessionToken = Annotated[str | None, Depends(session_cookie)]
same_origin = [Depends(require_same_origin)]
router = APIRouter(tags=["Викладачі"])


class TeacherLogin(BaseModel):
    email: str = Field(min_length=1, max_length=254)
    password: SecretStr = Field(min_length=1, max_length=1024)
    remember: bool = False

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return normalize_teacher_email(value)


class PasswordRecovery(BaseModel):
    email: str = Field(min_length=1, max_length=254)

    @field_validator('email')
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return normalize_teacher_email(value)


@router.post('/teacher/auth/recover', status_code=204, dependencies=same_origin)
def request_password_recovery(payload: PasswordRecovery, request: Request, db: Db) -> Response:
    row = db.execute(
        f'''SELECT l.id FROM licenses l WHERE l.teacher_email = %(email)s
            AND {ACTIVE_LICENSE} FOR UPDATE OF l''',
        {**read_clock(db, request), 'email': payload.email},
    ).fetchone()
    if row:
        db.execute(
            '''INSERT INTO license_activity (license_id, actor_login, action)
               SELECT %s, 'Система', 'password_recovery_requested'
               WHERE NOT EXISTS (
                   SELECT 1 FROM license_activity WHERE license_id = %s
                     AND action = 'password_recovery_requested'
                     AND occurred_at > clock_timestamp() - interval '15 minutes'
               )''',
            (row['id'], row['id']),
        )
        db.commit()
    return Response(status_code=204)


class SetPassword(BaseModel):
    token: str = Field(pattern=TOKEN_PATTERN)
    password: SecretStr = Field(min_length=12, max_length=1024)


class PasswordLink(BaseModel):
    path: str
    expires_at: datetime


class TeacherLicense(BaseModel):
    id: int
    company: str
    seats: int
    expires_on: date | None


class TeacherAccess(BaseModel):
    id: UUID
    email: str
    license: TeacherLicense
    profile_name: str | None = None
    first_login: bool = False


def access_response(teacher, license_row, *, first_login: bool = False) -> TeacherAccess:
    email = teacher['email']
    if license_row.get('recipient_email') == email:
        profile_name = license_row.get('recipient_name')
    elif license_row.get('leader_email') == email:
        profile_name = license_row.get('leader_name')
    else:
        profile_name = None
    return TeacherAccess(
        id=teacher['id'], email=email, license=TeacherLicense(**license_row),
        profile_name=profile_name, first_login=first_login,
    )


@router.post("/licenses/{license_id}/teacher-setup", status_code=201, dependencies=same_origin)
def create_password_link(license_id: int, request: Request, db: Db, admin: CurrentAdmin) -> PasswordLink:
    lock_license_writes(db)
    clock = read_clock(db, request)
    license_row = read_license(db, clock, license_id)
    if license_row["status"] != "active":
        raise HTTPException(409, "Посилання можна створити лише для активної ліцензії.")
    db.execute("UPDATE license_messages SET body='' WHERE license_id=%s AND kind='password_setup'", (license_id,))
    token = secrets.token_urlsafe(32)
    link = db.execute(
        """
        INSERT INTO teacher_password_links (license_id, token_hash, email, expires_at)
        VALUES (%s, %s, %s, clock_timestamp() + interval '24 hours')
        ON CONFLICT (license_id) DO UPDATE
        SET token_hash = EXCLUDED.token_hash, email = EXCLUDED.email, expires_at = EXCLUDED.expires_at
        RETURNING expires_at
        """,
        (license_id, token_hash(token), license_row["teacher_email"]),
    ).fetchone()
    db.commit()
    return PasswordLink(path=f"/teacher/#setup/{token}", expires_at=link["expires_at"])


@router.post("/teacher/auth/password", status_code=204, dependencies=same_origin)
def set_password(payload: SetPassword, request: Request, db: Db) -> Response:
    lock_license_writes(db)
    clock = read_clock(db, request)
    link = db.execute(
        f"""
        DELETE FROM teacher_password_links p USING licenses l
        WHERE p.token_hash = %(token)s AND p.expires_at > %(as_of)s
          AND l.id = p.license_id AND l.teacher_email = p.email AND {ACTIVE_LICENSE}
        RETURNING p.email, p.license_id
        """,
        {**clock, "token": token_hash(payload.token)},
    ).fetchone()
    if link is None:
        raise HTTPException(400, "invalid_password_link")
    db.execute("UPDATE license_messages SET body='' WHERE license_id=%s AND kind='password_setup'", (link["license_id"],))
    teacher = db.execute(
        """
        INSERT INTO teachers (email, password_hash) VALUES (%s, %s)
        ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash
        RETURNING id
        """,
        (link["email"], passwords.hash(payload.password.get_secret_value())),
    ).fetchone()
    db.execute("DELETE FROM teacher_sessions WHERE teacher_id = %s", (teacher["id"],))
    db.commit()
    response = Response(status_code=204)
    clear_cookie(response, request)
    return response


@router.post("/teacher/auth/login", dependencies=same_origin)
def login(payload: TeacherLogin, request: Request, response: Response, db: Db) -> TeacherAccess:
    address = request.client.host if request.client else "unknown"
    db.execute("DELETE FROM teacher_login_attempts WHERE reset_at <= now()")
    rate = db.execute(
        """
        INSERT INTO teacher_login_attempts (address, attempts, reset_at)
        VALUES (%s, 1, now() + interval '5 minutes')
        ON CONFLICT (address) DO UPDATE SET attempts = teacher_login_attempts.attempts + 1
        RETURNING attempts
        """,
        (address,),
    ).fetchone()
    if rate["attempts"] > 10:
        db.commit()
        raise HTTPException(429, "too_many_attempts")

    teacher = db.execute("SELECT * FROM teachers WHERE email = %s FOR SHARE", (payload.email,)).fetchone()
    stored_hash = teacher["password_hash"] if teacher else UNKNOWN_ACCOUNT_HASH
    valid = password_matches(stored_hash, payload.password.get_secret_value())
    if teacher is None or not valid:
        db.commit()
        raise HTTPException(401, "invalid_credentials")

    license_row = db.execute(
        f"SELECT l.* FROM licenses l WHERE l.teacher_email = %(email)s AND {ACTIVE_LICENSE} FOR SHARE OF l",
        {**read_clock(db, request), "email": teacher["email"]},
    ).fetchone()
    db.execute("DELETE FROM teacher_login_attempts WHERE address = %s", (address,))
    if license_row is None:
        db.commit()
        raise HTTPException(403, "inactive_license")

    first_login = db.execute(
        """INSERT INTO teacher_first_logins (teacher_id) VALUES (%s)
           ON CONFLICT DO NOTHING RETURNING teacher_id""",
        (teacher["id"],),
    ).fetchone() is not None
    delete_session(db, request.cookies.get(COOKIE_NAME))
    db.execute("DELETE FROM teacher_sessions WHERE expires_at <= now()")
    lifetime = REMEMBER_DAYS * 86400 if payload.remember else SESSION_HOURS * 3600
    token = secrets.token_urlsafe(32)
    db.execute(
        """
        INSERT INTO teacher_sessions (token_hash, teacher_id, license_id, expires_at)
        VALUES (%s, %s, %s, now() + make_interval(secs => %s))
        """,
        (token_hash(token), teacher["id"], license_row["id"], lifetime),
    )
    db.commit()
    response.set_cookie(
        COOKIE_NAME, token, path=COOKIE_PATH, max_age=lifetime if payload.remember else None,
        httponly=True, secure=request.app.state.settings.cookie_secure, samesite="lax",
    )
    return access_response(teacher, license_row, first_login=first_login)


def current_teacher(request: Request, db: Db, token: SessionToken) -> TeacherAccess:
    if not token or len(token) != 43:
        raise HTTPException(401, "session_required")
    row = db.execute(
        f"""
        SELECT t.id AS teacher_id, t.email, l.id, l.company, l.seats, l.expires_on,
               l.recipient_name, l.recipient_email, l.leader_name, l.leader_email,
               (l.teacher_email = t.email AND {ACTIVE_LICENSE}) AS active
        FROM teacher_sessions s
        JOIN teachers t ON t.id = s.teacher_id
        JOIN licenses l ON l.id = s.license_id
        WHERE s.token_hash = %(token)s AND s.expires_at > %(as_of)s
        """,
        {**read_clock(db, request), "token": token_hash(token)},
    ).fetchone()
    if row is None:
        raise HTTPException(401, "session_required")
    if not row["active"]:
        raise HTTPException(403, "inactive_license")
    return access_response({"id": row["teacher_id"], "email": row["email"]}, row)


@router.get("/teacher/auth/me")
def me(teacher: Annotated[TeacherAccess, Depends(current_teacher)]) -> TeacherAccess:
    return teacher


CurrentTeacher = Annotated[TeacherAccess, Depends(current_teacher)]
Usage = Literal['embedded', 'physics', 'mathematics', 'other']
AgeCategory = Literal['under_8', '8_9', '10_11', '12_13', '14_15', '16_plus']


class ClassSettings(BaseModel):
    usage: list[Usage] = Field(max_length=4)
    custom_usage: str | None = Field(default=None, max_length=120)
    age_categories: list[AgeCategory] = Field(max_length=6)

    @field_validator('custom_usage', mode='before')
    @classmethod
    def trim_custom_usage(cls, value):
        return (value.strip() or None) if isinstance(value, str) else value

    @model_validator(mode='after')
    def validate_selection(self):
        if len(set(self.usage)) != len(self.usage) or len(set(self.age_categories)) != len(self.age_categories):
            raise ValueError('Selections must be unique.')
        if ('other' in self.usage) != bool(self.custom_usage):
            raise ValueError('A custom description is required only when Other is selected.')
        return self


class StoredClassSettings(ClassSettings):
    class_id: UUID


@router.get('/teacher/class-settings')
def list_class_settings(db: Db, teacher: CurrentTeacher) -> list[StoredClassSettings]:
    rows = db.execute(
        'SELECT class_id, usage, custom_usage, age_categories FROM teacher_class_settings WHERE teacher_id=%s ORDER BY class_id',
        (teacher.id,),
    ).fetchall()
    return [StoredClassSettings(**row) for row in rows]


@router.get('/teacher/class-settings/{class_id}')
def get_class_settings(class_id: UUID, db: Db, teacher: CurrentTeacher) -> StoredClassSettings:
    row = db.execute(
        'SELECT class_id, usage, custom_usage, age_categories FROM teacher_class_settings WHERE teacher_id=%s AND class_id=%s',
        (teacher.id, class_id),
    ).fetchone()
    if row is None:
        raise HTTPException(404, 'class_settings_not_found')
    return StoredClassSettings(**row)


@router.put('/teacher/class-settings/{class_id}', dependencies=same_origin)
def upsert_class_settings(class_id: UUID, payload: ClassSettings, db: Db, teacher: CurrentTeacher) -> StoredClassSettings:
    db.execute(
        '''INSERT INTO teacher_class_settings (teacher_id, class_id, usage, custom_usage, age_categories)
           VALUES (%s, %s, %s, %s, %s)
           ON CONFLICT (teacher_id, class_id) DO UPDATE SET usage=EXCLUDED.usage,
               custom_usage=EXCLUDED.custom_usage, age_categories=EXCLUDED.age_categories''',
        (teacher.id, class_id, payload.usage, payload.custom_usage, payload.age_categories),
    )
    db.commit()
    return StoredClassSettings(class_id=class_id, **payload.model_dump())


@router.delete('/teacher/class-settings/{class_id}', status_code=204, dependencies=same_origin)
def delete_class_settings(class_id: UUID, db: Db, teacher: CurrentTeacher) -> Response:
    db.execute('DELETE FROM teacher_class_settings WHERE teacher_id=%s AND class_id=%s', (teacher.id, class_id))
    db.commit()
    return Response(status_code=204)


def delete_session(db: Db, token: str | None):
    if token and len(token) == 43:
        db.execute("DELETE FROM teacher_sessions WHERE token_hash = %s", (token_hash(token),))


def clear_cookie(response: Response, request: Request):
    response.delete_cookie(
        COOKIE_NAME, path=COOKIE_PATH, httponly=True,
        secure=request.app.state.settings.cookie_secure, samesite="lax",
    )


@router.post("/teacher/auth/logout", status_code=204, dependencies=same_origin)
def logout(request: Request, db: Db, token: SessionToken) -> Response:
    delete_session(db, token)
    db.commit()
    response = Response(status_code=204)
    clear_cookie(response, request)
    return response


class TeacherClassInput(BaseModel):
    settings: ClassSettings | None = None
    name: str = Field(min_length=1, max_length=32)
    seats: int = Field(ge=1, le=100000)

    @field_validator('name')
    @classmethod
    def clean_name(cls, value):
        value = value.strip()
        if not value:
            raise ValueError('Class name is required.')
        return value


def lock_class_quota(db: Db, teacher: TeacherAccess):
    row = db.execute(
        'SELECT seats FROM licenses WHERE id=%s FOR UPDATE', (teacher.license.id,)
    ).fetchone()
    if row is None:
        raise HTTPException(403, 'inactive_license')
    return row['seats']


def class_row(db: Db, teacher: TeacherAccess, class_id: UUID):
    row = db.execute(
        '''SELECT id, name, seats, pin, created_at FROM teacher_classes
           WHERE id=%s AND teacher_id=%s AND license_id=%s''',
        (class_id, teacher.id, teacher.license.id),
    ).fetchone()
    if row is None:
        raise HTTPException(404, 'class_not_found')
    return row


@router.get('/teacher/classes')
def list_teacher_classes(db: Db, teacher: CurrentTeacher, limit: int = 10, offset: int = 0):
    if not 1 <= limit <= 100 or offset < 0:
        raise HTTPException(422, 'invalid_pagination')
    rows = db.execute(
        '''SELECT id, name, seats, pin, created_at FROM teacher_classes
           WHERE teacher_id=%s AND license_id=%s
           ORDER BY created_at DESC, id LIMIT %s OFFSET %s''',
        (teacher.id, teacher.license.id, limit, offset),
    ).fetchall()
    summary = db.execute(
        '''SELECT count(*) AS total, COALESCE(sum(seats), 0) AS allocated
           FROM teacher_classes WHERE license_id=%s''', (teacher.license.id,)
    ).fetchone()
    return {'items': rows, 'total': summary['total'], 'allocated': summary['allocated'],
            'available': max(0, teacher.license.seats - summary['allocated'])}


@router.get('/teacher/classes/{class_id}')
def get_teacher_class(class_id: UUID, db: Db, teacher: CurrentTeacher):
    return class_row(db, teacher, class_id)



def save_class_settings(db, teacher, class_id, settings):
    if settings is None:
        return
    db.execute(
        '''INSERT INTO teacher_class_settings (teacher_id, class_id, usage, custom_usage, age_categories)
           VALUES (%s, %s, %s, %s, %s)
           ON CONFLICT (teacher_id, class_id) DO UPDATE SET usage=EXCLUDED.usage,
             custom_usage=EXCLUDED.custom_usage, age_categories=EXCLUDED.age_categories''',
        (teacher.id, class_id, settings.usage, settings.custom_usage, settings.age_categories),
    )


@router.post('/teacher/classes', status_code=201, dependencies=same_origin)
def create_teacher_class(payload: TeacherClassInput, db: Db, teacher: CurrentTeacher):
    quota = lock_class_quota(db, teacher)
    allocated = db.execute(
        'SELECT COALESCE(sum(seats), 0) AS total FROM teacher_classes WHERE license_id=%s',
        (teacher.license.id,),
    ).fetchone()['total']
    if allocated + payload.seats > quota:
        raise HTTPException(409, 'class_quota_exceeded')
    for _ in range(20):
        pin = f'{secrets.randbelow(1000000):06d}'
        row = db.execute(
            '''INSERT INTO teacher_classes (license_id, teacher_id, name, seats, pin)
               VALUES (%s, %s, %s, %s, %s) ON CONFLICT (pin) DO NOTHING
               RETURNING id, name, seats, pin, created_at''',
            (teacher.license.id, teacher.id, payload.name, payload.seats, pin),
        ).fetchone()
        if row:
            save_class_settings(db, teacher, row['id'], payload.settings)
            db.commit()
            return row
    raise HTTPException(503, 'pin_generation_failed')


@router.put('/teacher/classes/{class_id}', dependencies=same_origin)
def update_teacher_class(class_id: UUID, payload: TeacherClassInput, db: Db, teacher: CurrentTeacher):
    quota = lock_class_quota(db, teacher)
    current = class_row(db, teacher, class_id)
    student_count = db.execute('SELECT count(*) AS n FROM students WHERE class_id=%s AND deleted_at IS NULL', (class_id,)).fetchone()['n']
    if payload.seats < student_count:
        raise HTTPException(409, 'class_below_student_count')
    allocated = db.execute(
        '''SELECT COALESCE(sum(seats), 0) AS total FROM teacher_classes
           WHERE license_id=%s AND id<>%s''', (teacher.license.id, class_id)
    ).fetchone()['total']
    if allocated + payload.seats > quota and payload.seats > current['seats']:
        raise HTTPException(409, 'class_quota_exceeded')
    row = db.execute(
        '''UPDATE teacher_classes SET name=%s, seats=%s WHERE id=%s AND teacher_id=%s
           RETURNING id, name, seats, pin, created_at''',
        (payload.name, payload.seats, class_id, teacher.id),
    ).fetchone()
    save_class_settings(db, teacher, class_id, payload.settings)
    db.commit()
    return row


@router.delete('/teacher/classes/{class_id}', status_code=204, dependencies=same_origin)
def delete_teacher_class(class_id: UUID, db: Db, teacher: CurrentTeacher):
    lock_class_quota(db, teacher)
    class_row(db, teacher, class_id)
    db.execute('DELETE FROM teacher_class_settings WHERE teacher_id=%s AND class_id=%s', (teacher.id, class_id))
    db.execute('DELETE FROM teacher_classes WHERE id=%s AND teacher_id=%s', (class_id, teacher.id))
    db.commit()
    return Response(status_code=204)
