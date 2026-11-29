from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import auth, licenses, teachers, license_cards, students, notifications
from .db import Settings, make_pool, migrate

FRONTEND = Path(__file__).resolve().parent.parent / "admin-prototype"
TEACHER_FRONTEND = FRONTEND.parent / "teacher-portal" / "dist"


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.settings = Settings.from_env()
    with make_pool(app.state.settings) as pool:
        pool.wait(timeout=30)
        app.state.pool = pool
        with pool.connection() as db:
            migrate(db)
            auth.initialize_admin(db, app.state.settings)
        yield


app = FastAPI(title="Robocode XR API", version="1.1.0", lifespan=lifespan, redoc_url=None)
app.include_router(auth.router, prefix="/api/v1")
app.include_router(licenses.router, prefix="/api/v1")
app.include_router(students.router, prefix="/api/v1")
app.include_router(notifications.router, prefix="/api/v1")
app.include_router(teachers.router, prefix="/api/v1")
app.include_router(license_cards.router, prefix="/api/v1")


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content={"detail": [
        {key: item[key] for key in ("loc", "msg", "type")} for item in exc.errors()
    ]})


@app.middleware("http")
async def response_headers(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    elif request.url.path.startswith(("/src/", "/teacher/")):
        response.headers["Cache-Control"] = "no-cache"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    return response


@app.get("/healthz", include_in_schema=False)
def health(db: auth.Db):
    db.execute("SELECT 1")
    return {"status": "ok"}


app.mount("/src", StaticFiles(directory=FRONTEND / "src"), name="admin-assets")
app.mount("/teacher", StaticFiles(directory=TEACHER_FRONTEND, html=True), name="teacher-portal")


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(FRONTEND / "index.html", headers={"Cache-Control": "no-cache"})
