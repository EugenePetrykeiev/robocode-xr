import hashlib
import secrets
from typing import Annotated

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import APIKeyCookie
from psycopg import Connection
from pydantic import BaseModel, Field, SecretStr

from .db import Settings, get_db

COOKIE_NAME = "rx_admin_session"
SESSION_HOURS = 12
REMEMBER_DAYS = 30
passwords = PasswordHasher()
session_cookie = APIKeyCookie(name=COOKIE_NAME, auto_error=False, scheme_name="AdminSession")
Db = Annotated[Connection, Depends(get_db)]


def initialize_admin(db: Connection, settings: Settings):
    admin = db.execute("SELECT login, password_hash FROM administrators WHERE id = 1").fetchone()
    if (admin and admin["login"] == settings.admin_login
            and password_matches(admin["password_hash"], settings.admin_password)):
        return
    db.execute(
        """
        INSERT INTO administrators (id, login, password_hash) VALUES (1, %s, %s)
        ON CONFLICT (id) DO UPDATE SET login = EXCLUDED.login, password_hash = EXCLUDED.password_hash
        """,
        (settings.admin_login, passwords.hash(settings.admin_password)),
    )
    db.execute("DELETE FROM admin_sessions WHERE admin_id = 1")


def password_matches(password_hash: str, password: str) -> bool:
    try:
        return passwords.verify(password_hash, password)
    except VerifyMismatchError:
        return False


def token_hash(token: str):
    return hashlib.sha256(token.encode()).digest()


def require_same_origin(request: Request):
    origin = request.headers.get("origin")
    expected = request.app.state.settings.app_origin or str(request.base_url).rstrip("/")
    if (origin is not None and origin != expected) or request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, "Зміна даних з цього джерела заборонена.")


class Login(BaseModel):
    login: str = Field(min_length=1, max_length=100)
    password: SecretStr = Field(min_length=1, max_length=1024)
    remember: bool = False


class Admin(BaseModel):
    login: str


def current_admin(db: Db, token: Annotated[str | None, Depends(session_cookie)]) -> Admin:
    if token and len(token) == 43:
        admin = db.execute(
            """
            SELECT a.login FROM admin_sessions s
            JOIN administrators a ON a.id = s.admin_id
            WHERE s.token_hash = %s AND s.expires_at > now()
            """,
            (token_hash(token),),
        ).fetchone()
        if admin:
            return Admin(**admin)
    raise HTTPException(401, "Увійдіть до панелі адміністратора.")


CurrentAdmin = Annotated[Admin, Depends(current_admin)]
router = APIRouter(prefix="/auth", tags=["Вхід адміністратора"])


@router.post("/login", dependencies=[Depends(require_same_origin)])
def login(payload: Login, request: Request, response: Response, db: Db) -> Admin:
    address = request.client.host if request.client else "unknown"
    db.execute("DELETE FROM admin_login_attempts WHERE reset_at <= now()")
    rate = db.execute(
        """
        INSERT INTO admin_login_attempts (address, attempts, reset_at)
        VALUES (%s, 1, now() + interval '5 minutes')
        ON CONFLICT (address) DO UPDATE SET attempts = admin_login_attempts.attempts + 1
        RETURNING attempts
        """,
        (address,),
    ).fetchone()
    if rate["attempts"] > 10:
        db.commit()
        raise HTTPException(429, "Забагато спроб входу. Спробуйте за кілька хвилин.")

    admin = db.execute("SELECT id, login, password_hash FROM administrators WHERE id = 1 FOR SHARE").fetchone()
    valid = password_matches(admin["password_hash"], payload.password.get_secret_value())
    if not valid or admin["login"] != payload.login.strip():
        db.commit()
        raise HTTPException(401, "Неправильний логін або пароль.")

    db.execute("DELETE FROM admin_login_attempts WHERE address = %s", (address,))
    db.execute("DELETE FROM admin_sessions WHERE expires_at <= now()")
    old_token = request.cookies.get(COOKIE_NAME)
    if old_token and len(old_token) == 43:
        db.execute("DELETE FROM admin_sessions WHERE token_hash = %s", (token_hash(old_token),))

    token = secrets.token_urlsafe(32)
    lifetime = REMEMBER_DAYS * 86400 if payload.remember else SESSION_HOURS * 3600
    db.execute(
        """
        INSERT INTO admin_sessions (token_hash, admin_id, expires_at)
        VALUES (%s, %s, now() + make_interval(secs => %s))
        """,
        (token_hash(token), admin["id"], lifetime),
    )
    db.commit()
    response.set_cookie(
        COOKIE_NAME, token, max_age=lifetime if payload.remember else None,
        httponly=True, secure=request.app.state.settings.cookie_secure, samesite="lax",
    )
    return Admin(login=admin["login"])


@router.get("/me")
def me(admin: CurrentAdmin) -> Admin:
    return admin


@router.post("/logout", status_code=204, dependencies=[Depends(require_same_origin)])
def logout(request: Request, db: Db, token: Annotated[str | None, Depends(session_cookie)]) -> Response:
    if token and len(token) == 43:
        db.execute("DELETE FROM admin_sessions WHERE token_hash = %s", (token_hash(token),))
        db.commit()
    response = Response(status_code=204)
    response.delete_cookie(
        COOKIE_NAME, httponly=True, secure=request.app.state.settings.cookie_secure, samesite="lax",
    )
    return response
