from uuid import UUID

from fastapi import APIRouter, HTTPException
from psycopg.types.json import Jsonb

from .auth import Db
from .teachers import CurrentTeacher

router = APIRouter(tags=['Сповіщення'])


def presence_event(db, student_id: UUID, kind: str):
    row = db.execute(
        '''SELECT c.teacher_id, c.license_id, c.id AS class_id, c.name AS class_name,
                  s.id AS student_id, s.first_name, s.last_name, s.public_id
           FROM students s JOIN teacher_classes c ON c.id=s.class_id
           WHERE s.id=%s AND s.deleted_at IS NULL''', (student_id,)
    ).fetchone()
    if not row:
        return
    # Serialize event IDs per licence so a polling cursor cannot skip a late commit.
    db.execute('SELECT pg_advisory_xact_lock(990, %s)', (row['license_id'],))
    payload = {key: str(value) for key, value in row.items() if key not in ('teacher_id', 'license_id')}
    db.execute(
        'INSERT INTO teacher_notifications(teacher_id,license_id,kind,payload) VALUES (%s,%s,%s,%s)',
        (row['teacher_id'], row['license_id'], kind, Jsonb(payload)),
    )


@router.get('/teacher/notifications')
def notifications(db: Db, teacher: CurrentTeacher, after: int | None = None, limit: int = 50):
    if after is not None and after < 0 or not 1 <= limit <= 100:
        raise HTTPException(422, 'invalid_pagination')
    expired = db.execute(
        '''UPDATE student_sessions ss SET disconnect_notified=true FROM students s, teacher_classes c
           WHERE ss.student_id=s.id AND s.class_id=c.id
             AND c.teacher_id=%s AND c.license_id=%s AND s.deleted_at IS NULL
             AND NOT ss.disconnect_notified
             AND (ss.last_seen <= now()-interval '90 seconds' OR ss.expires_at <= now())
           RETURNING ss.student_id''', (teacher.id, teacher.license.id)
    ).fetchall()
    for row in expired:
        presence_event(db, row['student_id'], 'student_left')
    if after is None:
        rows = db.execute(
            '''SELECT id,kind,payload,created_at FROM teacher_notifications
               WHERE teacher_id=%s AND license_id=%s ORDER BY id DESC LIMIT %s''',
            (teacher.id, teacher.license.id, limit),
        ).fetchall()
        rows.reverse()
    else:
        rows = db.execute(
            '''SELECT id,kind,payload,created_at FROM teacher_notifications
               WHERE teacher_id=%s AND license_id=%s AND id>%s ORDER BY id LIMIT %s''',
            (teacher.id, teacher.license.id, after, limit),
        ).fetchall()
    db.commit()
    return {'items': rows, 'cursor': max((row['id'] for row in rows), default=after or 0),
            'has_more': after is not None and len(rows) == limit}
