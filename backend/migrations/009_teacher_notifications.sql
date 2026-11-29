CREATE TABLE teacher_notifications (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 teacher_id uuid NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
 license_id integer NOT NULL REFERENCES licenses(id),
 kind text NOT NULL,
 payload jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX teacher_notifications_feed ON teacher_notifications(teacher_id, license_id, id DESC);
ALTER TABLE student_sessions ADD COLUMN disconnect_notified boolean NOT NULL DEFAULT false;
