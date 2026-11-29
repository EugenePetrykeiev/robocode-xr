import secrets
from typing import Annotated, Literal
from psycopg.types.json import Jsonb
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel, Field, field_validator, model_validator

from .auth import Db, token_hash
from .notifications import presence_event
from .licenses import ACTIVE_LICENSE, read_clock
from .teachers import CurrentTeacher, class_row, lock_class_quota, same_origin

router = APIRouter(tags=['Учні та Unity'])


class StudentInput(BaseModel):
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)

    @field_validator('first_name', 'last_name')
    @classmethod
    def clean_name(cls, value):
        value = value.strip()
        if not value:
            raise ValueError('Name is required')
        return value


class StudentBatch(BaseModel):
    students: list[StudentInput] = Field(min_length=1, max_length=500)


class LevelInput(BaseModel):
    is_open: bool


def owned_student(db, teacher, student_id):
    row = db.execute(
        '''SELECT s.id, s.public_id, s.first_name, s.last_name, s.class_id,
                  c.name AS class_name, c.pin, s.played_seconds
           FROM students s JOIN teacher_classes c ON c.id=s.class_id
           WHERE s.id=%s AND s.deleted_at IS NULL AND c.teacher_id=%s AND c.license_id=%s''',
        (student_id, teacher.id, teacher.license.id),
    ).fetchone()
    if not row:
        raise HTTPException(404, 'student_not_found')
    return row


def student_details(db, row):
    levels = db.execute(
        'SELECT level, is_open, completed FROM student_levels WHERE student_id=%s ORDER BY level',
        (row['id'],),
    ).fetchall()
    session = db.execute(
        '''SELECT location, activity, last_seen, started_at,
                  GREATEST(0, EXTRACT(EPOCH FROM (now() - last_seen))) AS unaccounted_seconds,
                  last_seen > now() - interval '90 seconds' AND expires_at > now() AS online,
                  last_action < now() - interval '2 minutes' AS idle
           FROM student_sessions WHERE student_id=%s''', (row['id'],)
    ).fetchone()
    presence = session if session and session['online'] else None
    return {**row, 'levels': levels, 'presence': presence,
            'played_seconds': float(row.get('played_seconds', 0)) + (float(presence['unaccounted_seconds']) if presence else 0)}


@router.get('/teacher/students')
def search_students(db: Db, teacher: CurrentTeacher, q: str = '', limit: int = 25, offset: int = 0):
    if len(q) > 200 or not 1 <= limit <= 100 or offset < 0:
        raise HTTPException(422, 'invalid_search')
    # Escape wildcard characters so a name search is literal.
    term = q.strip().replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
    rows = db.execute(
        """SELECT s.id, s.public_id, s.first_name, s.last_name, s.class_id, c.name AS class_name
           FROM students s JOIN teacher_classes c ON c.id=s.class_id
           WHERE c.teacher_id=%s AND c.license_id=%s AND s.deleted_at IS NULL
             AND (s.public_id ILIKE %s OR (s.first_name || ' ' || s.last_name) ILIKE %s)
           ORDER BY s.last_name, s.first_name, s.id LIMIT %s OFFSET %s""",
        (teacher.id, teacher.license.id, '%' + term + '%', '%' + term + '%', limit, offset),
    ).fetchall()
    return {'items': rows}


@router.get('/teacher/classes/{class_id}/students')
def list_students(class_id: UUID, db: Db, teacher: CurrentTeacher, limit: int = 100, offset: int = 0):
    class_row(db, teacher, class_id)
    if not 1 <= limit <= 100 or offset < 0:
        raise HTTPException(422, 'invalid_pagination')
    rows = db.execute(
        '''SELECT s.id, s.public_id, s.first_name, s.last_name, s.class_id,
                  s.played_seconds + CASE WHEN ss.last_seen > now() - interval '90 seconds' AND ss.expires_at > now()
                    THEN GREATEST(0, EXTRACT(EPOCH FROM (now() - ss.last_seen))) ELSE 0 END AS played_seconds,
                  COALESCE((SELECT json_agg(json_build_object(
                      'level', sl.level, 'is_open', sl.is_open, 'completed', sl.completed)
                      ORDER BY sl.level) FROM student_levels sl WHERE sl.student_id=s.id), '[]'::json) AS levels,
                  CASE WHEN ss.last_seen > now() - interval '90 seconds' AND ss.expires_at > now()
                    THEN json_build_object('location', ss.location, 'activity', ss.activity,
                      'last_seen', ss.last_seen, 'started_at', ss.started_at, 'online', true,
                      'idle', ss.last_action < now() - interval '2 minutes')
                    ELSE NULL END AS presence
           FROM students s LEFT JOIN student_sessions ss ON ss.student_id=s.id
           WHERE s.class_id=%s AND s.deleted_at IS NULL
           ORDER BY s.created_at, s.id LIMIT %s OFFSET %s''', (class_id, limit, offset)
    ).fetchall()
    count = db.execute('SELECT count(*) AS n FROM students WHERE class_id=%s AND deleted_at IS NULL', (class_id,)).fetchone()['n']
    return {'items': rows, 'total': count}



@router.post('/teacher/classes/{class_id}/students', status_code=201, dependencies=same_origin)
def create_students(class_id: UUID, payload: StudentBatch, db: Db, teacher: CurrentTeacher):
    lock_class_quota(db, teacher)
    current = class_row(db, teacher, class_id)
    count = db.execute('SELECT count(*) AS n FROM students WHERE class_id=%s AND deleted_at IS NULL', (class_id,)).fetchone()['n']
    if count + len(payload.students) > current['seats']:
        raise HTTPException(409, 'class_capacity_exceeded')
    result = []
    for student in payload.students:
        row = db.execute(
            '''INSERT INTO students (class_id, first_name, last_name) VALUES (%s, %s, %s)
               RETURNING id, public_id, first_name, last_name, class_id''',
            (class_id, student.first_name, student.last_name),
        ).fetchone()
        db.execute('INSERT INTO student_levels (student_id, level) SELECT %s, generate_series(1,16)', (row['id'],))
        result.append(student_details(db, row))
    db.commit()
    return {'items': result}


@router.get('/teacher/students/{student_id}')
def get_student(student_id: UUID, db: Db, teacher: CurrentTeacher):
    return student_details(db, owned_student(db, teacher, student_id))


@router.put('/teacher/students/{student_id}/levels/{level}', dependencies=same_origin)
def set_level(student_id: UUID, level: int, payload: LevelInput, db: Db, teacher: CurrentTeacher):
    lock_class_quota(db, teacher)
    owned_student(db, teacher, student_id)
    row = db.execute(
        '''UPDATE student_levels SET is_open=%s WHERE student_id=%s AND level=%s
           RETURNING level, is_open, completed''', (payload.is_open, student_id, level)
    ).fetchone()
    if not row:
        raise HTTPException(404, 'level_not_found')
    db.commit()
    return row


@router.put('/teacher/students/{student_id}', dependencies=same_origin)
def edit_student(student_id: UUID, payload: StudentInput, db: Db, teacher: CurrentTeacher):
    lock_class_quota(db, teacher)
    owned_student(db, teacher, student_id)
    db.execute('UPDATE students SET first_name=%s, last_name=%s WHERE id=%s',
               (payload.first_name, payload.last_name, student_id))
    result = student_details(db, owned_student(db, teacher, student_id))
    db.commit()
    return result


class ClassLevelsInput(BaseModel):
    level: int | None = Field(default=None, ge=1, le=16)
    is_open: bool

    @model_validator(mode='after')
    def validate_reset(self):
        if self.level is None and self.is_open:
            raise ValueError('Select a level to open.')
        return self


@router.put('/teacher/classes/{class_id}/levels', dependencies=same_origin)
def set_class_levels(class_id: UUID, payload: ClassLevelsInput, db: Db, teacher: CurrentTeacher):
    lock_class_quota(db, teacher)
    class_row(db, teacher, class_id)
    result = db.execute(
        '''UPDATE student_levels sl SET is_open=%s FROM students s
           WHERE sl.student_id=s.id AND s.class_id=%s AND s.deleted_at IS NULL
             AND (%s::integer IS NULL OR sl.level=%s)
           RETURNING sl.student_id''',
        (payload.is_open, class_id, payload.level, payload.level),
    )
    changed = result.rowcount
    db.commit()
    return {'updated_levels': changed}


@router.delete('/teacher/students/{student_id}', status_code=204, dependencies=same_origin)
def delete_student(student_id: UUID, db: Db, teacher: CurrentTeacher):
    lock_class_quota(db, teacher)
    owned_student(db, teacher, student_id)
    db.execute('UPDATE students SET deleted_at=now() WHERE id=%s', (student_id,))
    db.execute('DELETE FROM student_sessions WHERE student_id=%s', (student_id,))
    db.commit()
    return Response(status_code=204)


class PinInput(BaseModel):
    pin: str = Field(pattern=r'^\d{6}$')


class JoinInput(PinInput):
    student_id: UUID | None = None
    public_id: str | None = Field(default=None, max_length=32)
    first_name: str | None = Field(default=None, max_length=100)
    last_name: str | None = Field(default=None, max_length=100)

    @model_validator(mode='after')
    def validate_identity(self):
        selectors = int(self.student_id is not None) + int(bool(self.public_id)) + int(bool(self.first_name or self.last_name))
        if selectors != 1 or bool(self.first_name) != bool(self.last_name):
            raise ValueError('Provide a student UUID, public ID, or both names.')
        return self


class HeartbeatInput(BaseModel):
    location: Literal['menu', 'level']
    level: int | None = Field(default=None, ge=1, le=16)
    activity: Literal['code', 'circuit', 'moving'] | None = None
    action: bool = False
    completed_level: int | None = Field(default=None, ge=1, le=16)


def rate_limit(db, request):
    address = request.client.host if request.client else 'unknown'
    row = db.execute(
        '''INSERT INTO unity_attempts(address, attempts, reset_at)
           VALUES (%s, 1, now() + interval '5 minutes')
           ON CONFLICT (address) DO UPDATE SET
             attempts=CASE WHEN unity_attempts.reset_at <= now() THEN 1 ELSE unity_attempts.attempts+1 END,
             reset_at=CASE WHEN unity_attempts.reset_at <= now() THEN now()+interval '5 minutes' ELSE unity_attempts.reset_at END
           RETURNING attempts''', (address,)
    ).fetchone()
    db.commit()
    if row['attempts'] > 60:
        raise HTTPException(429, 'too_many_attempts')


@router.post('/unity/classes/lookup')
def unity_lookup(payload: PinInput, request: Request, db: Db):
    rate_limit(db, request)
    row = db.execute(
        f'''SELECT c.id, c.name FROM teacher_classes c JOIN licenses l ON l.id=c.license_id
            JOIN teachers t ON t.id=c.teacher_id
            WHERE c.pin=%(pin)s AND l.teacher_email=t.email AND {ACTIVE_LICENSE}''',
        {**read_clock(db, request), 'pin': payload.pin},
    ).fetchone()
    if not row:
        raise HTTPException(404, 'class_not_found')
    students = db.execute(
        '''SELECT id, public_id, first_name, last_name FROM students
           WHERE class_id=%s AND deleted_at IS NULL ORDER BY last_name, first_name, id''',
        (row['id'],),
    ).fetchall()
    return {'class_name': row['name'], 'students': students}


@router.post('/unity/sessions', status_code=201)
def unity_join(payload: JoinInput, request: Request, db: Db):
    rate_limit(db, request)
    matches = db.execute(
        f'''SELECT s.id FROM students s JOIN teacher_classes c ON c.id=s.class_id
            JOIN licenses l ON l.id=c.license_id JOIN teachers t ON t.id=c.teacher_id
            WHERE c.pin=%(pin)s AND s.deleted_at IS NULL AND l.teacher_email=t.email AND {ACTIVE_LICENSE}
              AND (s.id=%(student)s OR upper(s.public_id)=upper(%(public_id)s)
                   OR (lower(s.first_name)=lower(%(first_name)s) AND lower(s.last_name)=lower(%(last_name)s)))
            ORDER BY s.id FOR UPDATE OF s''',
        {**read_clock(db, request), 'pin': payload.pin, 'student': payload.student_id,
         'public_id': payload.public_id, 'first_name': payload.first_name, 'last_name': payload.last_name},
    ).fetchall()
    if not matches:
        raise HTTPException(404, 'student_not_found')
    if len(matches) > 1:
        raise HTTPException(409, 'ambiguous_student')
    student = matches[0]
    existing = db.execute(
        '''SELECT student_id FROM student_sessions WHERE student_id=%s
           AND expires_at > now() AND last_seen > now() - interval '90 seconds' ''', (student['id'],)
    ).fetchone()
    if existing:
        raise HTTPException(409, 'student_already_online')
    stale = db.execute('SELECT disconnect_notified FROM student_sessions WHERE student_id=%s', (student['id'],)).fetchone()
    if stale and not stale['disconnect_notified']:
        presence_event(db, student['id'], 'student_left')
    token = secrets.token_urlsafe(32)
    db.execute(
        '''INSERT INTO student_sessions(student_id, token_hash, expires_at)
           VALUES (%s, %s, now()+interval '12 hours')
           ON CONFLICT (student_id) DO UPDATE SET token_hash=EXCLUDED.token_hash,
             expires_at=EXCLUDED.expires_at, last_seen=now(), last_action=now(), location='menu', activity=NULL, started_at=now(), disconnect_notified=false''',
        (student['id'], token_hash(token)),
    )
    presence_event(db, student['id'], 'student_joined')
    db.commit()
    return {'token': token, 'expires_in': 43200, 'heartbeat_seconds': 30}


def unity_session(request, db, authorization):
    if not authorization or not authorization.startswith('Bearer '):
        raise HTTPException(401, 'session_required')
    token = authorization[7:]
    if len(token) != 43:
        raise HTTPException(401, 'session_required')
    row = db.execute(
        f'''SELECT ss.student_id FROM student_sessions ss JOIN students s ON s.id=ss.student_id
            JOIN teacher_classes c ON c.id=s.class_id JOIN licenses l ON l.id=c.license_id
            JOIN teachers t ON t.id=c.teacher_id
            WHERE l.teacher_email=t.email AND ss.token_hash=%(token)s AND ss.expires_at>now()
              AND ss.last_seen>now()-interval '90 seconds' AND s.deleted_at IS NULL AND {ACTIVE_LICENSE}
            FOR UPDATE OF ss''',
        {**read_clock(db, request), 'token': token_hash(token)},
    ).fetchone()
    if not row:
        raise HTTPException(401, 'session_required')
    return row


@router.post('/unity/heartbeat')
def unity_heartbeat(payload: HeartbeatInput, request: Request, db: Db, authorization: Annotated[str | None, Header()] = None):
    session = unity_session(request, db, authorization)
    if payload.location == 'level' and payload.level is None:
        raise HTTPException(422, 'level_required')
    location = f'level:{payload.level}' if payload.location == 'level' else 'menu'
    if payload.completed_level:
        result = db.execute(
            '''UPDATE student_levels SET completed=true WHERE student_id=%s AND level=%s AND is_open=true
               RETURNING level''', (session['student_id'], payload.completed_level),
        ).fetchone()
        if not result:
            raise HTTPException(403, 'level_not_open')
    db.execute(
        '''UPDATE students s SET played_seconds=s.played_seconds + GREATEST(0, EXTRACT(EPOCH FROM (now()-ss.last_seen)))
           FROM student_sessions ss WHERE s.id=ss.student_id AND ss.token_hash=%s''',
        (token_hash(authorization[7:]),),
    )
    db.execute(
        '''UPDATE student_sessions SET last_seen=now(),
           last_action=CASE WHEN %s THEN now() ELSE last_action END, location=%s, activity=%s
           WHERE student_id=%s AND token_hash=%s''',
        (payload.action, location, payload.activity, session['student_id'], token_hash(authorization[7:])),
    )
    levels = db.execute('SELECT level, is_open, completed FROM student_levels WHERE student_id=%s ORDER BY level',
                        (session['student_id'],)).fetchall()
    db.commit()
    return {'levels': levels}


@router.delete('/unity/sessions', status_code=204)
def unity_logout(request: Request, db: Db, authorization: Annotated[str | None, Header()] = None):
    session = unity_session(request, db, authorization)
    presence_event(db, session['student_id'], 'student_left')
    db.execute(
        '''UPDATE students s SET played_seconds=s.played_seconds + GREATEST(0, EXTRACT(EPOCH FROM (now()-ss.last_seen)))
           FROM student_sessions ss WHERE s.id=ss.student_id AND ss.token_hash=%s''',
        (token_hash(authorization[7:]),),
    )
    db.execute('DELETE FROM student_sessions WHERE token_hash=%s', (token_hash(authorization[7:]),))
    db.commit()
    return Response(status_code=204)


class LegacyStudent(BaseModel):
    model_config = {'extra': 'allow'}
    id: UUID
    name: str = Field(min_length=1, max_length=201)
    access: list[list[bool]] = Field(default_factory=list)
    done: list[int] = Field(default_factory=list)


class LegacyClass(BaseModel):
    model_config = {'extra': 'allow'}
    id: UUID
    name: str = Field(min_length=1, max_length=32)
    seats: int = Field(ge=1, le=100000)
    pin: str = Field(pattern=r'^\d{6}$')
    students: list[LegacyStudent] = Field(default_factory=list)


@router.post('/teacher/classes/import', dependencies=same_origin)
def import_classes(payload: list[LegacyClass], db: Db, teacher: CurrentTeacher):
    if len(payload) > 1000:
        raise HTTPException(422, 'too_many_classes')
    quota = lock_class_quota(db, teacher)
    allocated = db.execute('SELECT COALESCE(sum(seats),0) AS n FROM teacher_classes WHERE license_id=%s',
                           (teacher.license.id,)).fetchone()['n']
    imported = []
    for legacy in payload:
        mapping = db.execute('SELECT class_id FROM teacher_class_imports WHERE teacher_id=%s AND legacy_id=%s',
                             (teacher.id, legacy.id)).fetchone()
        if mapping:
            imported.append(mapping['class_id'])
            continue
        if not legacy.name.strip() or len(legacy.students) > legacy.seats or allocated + legacy.seats > quota:
            raise HTTPException(409, 'legacy_class_quota_or_data_invalid')
        existing = db.execute('SELECT 1 FROM teacher_classes WHERE id=%s OR pin=%s', (legacy.id, legacy.pin)).fetchone()
        if existing:
            raise HTTPException(409, 'legacy_class_id_or_pin_conflict')
        db.execute('INSERT INTO teacher_classes(id,license_id,teacher_id,name,seats,pin,legacy_snapshot) VALUES (%s,%s,%s,%s,%s,%s,%s)',
                   (legacy.id, teacher.license.id, teacher.id, legacy.name.strip(), legacy.seats, legacy.pin, Jsonb(legacy.model_dump(mode='json'))))
        for student in legacy.students:
            names = student.name.strip().split(maxsplit=1)
            if len(names) != 2 or len(names[0]) > 100 or len(names[1]) > 100:
                raise HTTPException(422, 'legacy_student_name_invalid')
            db.execute('INSERT INTO students(id,class_id,first_name,last_name) VALUES (%s,%s,%s,%s)',
                       (student.id, legacy.id, names[0], names[1]))
            for level in range(1, 17):
                opened = bool(student.access and student.access[0][level-1]) if student.access and len(student.access[0]) >= level else False
                completed = bool(student.done and student.done[0] >= level)
                db.execute('INSERT INTO student_levels(student_id,level,is_open,completed) VALUES (%s,%s,%s,%s)',
                           (student.id, level, opened, completed))
        db.execute('INSERT INTO teacher_class_imports(teacher_id,legacy_id,class_id) VALUES (%s,%s,%s)',
                   (teacher.id, legacy.id, legacy.id))
        imported.append(legacy.id)
        allocated += legacy.seats
    db.commit()
    return {'imported': imported}
