import os
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import Request
from psycopg import Connection
from psycopg.conninfo import make_conninfo
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool


@dataclass(frozen=True)
class Settings:
    conninfo: str
    admin_login: str
    admin_password: str
    timezone: ZoneInfo
    cookie_secure: bool
    app_origin: str

    @classmethod
    def from_env(cls):
        login = os.environ.get("ADMIN_LOGIN", "").strip()
        password = os.environ.get("ADMIN_PASSWORD", "")
        if not login or len(login) > 100 or not 12 <= len(password) <= 1024:
            raise RuntimeError("Set ADMIN_LOGIN (1–100 characters) and ADMIN_PASSWORD (12–1024 characters).")
        secure = os.environ.get("COOKIE_SECURE", "false").lower()
        if secure not in {"true", "false"}:
            raise RuntimeError("COOKIE_SECURE must be either true or false.")
        return cls(
            conninfo=make_conninfo(
                host=os.environ.get("POSTGRES_HOST", "db"),
                port=os.environ.get("POSTGRES_PORT", "5432"),
                dbname=os.environ["POSTGRES_DB"],
                user=os.environ["POSTGRES_USER"],
                password=os.environ["POSTGRES_PASSWORD"],
                connect_timeout=5,
            ),
            admin_login=login,
            admin_password=password,
            timezone=ZoneInfo(os.environ.get("LICENSE_TIMEZONE", "Europe/Kyiv")),
            cookie_secure=secure == "true",
            app_origin=os.environ.get("APP_ORIGIN", "").rstrip("/"),
        )


def make_pool(settings: Settings):
    return ConnectionPool(
        settings.conninfo, min_size=1, max_size=8, open=False,
        kwargs={"row_factory": dict_row},
    )


def migrate(db: Connection):
    db.execute("SELECT pg_advisory_xact_lock(751101)")
    db.execute("CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY)")
    applied = {row["version"] for row in db.execute("SELECT version FROM schema_migrations")}
    for migration in sorted(Path(__file__).with_name("migrations").glob("*.sql")):
        if migration.name not in applied:
            db.execute(migration.read_text(encoding="utf-8"))
            db.execute("INSERT INTO schema_migrations VALUES (%s)", (migration.name,))


def get_db(request: Request) -> Iterator[Connection]:
    with request.app.state.pool.connection() as db:
        yield db
