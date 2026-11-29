ALTER TABLE students ADD COLUMN played_seconds double precision NOT NULL DEFAULT 0 CHECK (played_seconds >= 0);
ALTER TABLE student_sessions ADD COLUMN started_at timestamptz NOT NULL DEFAULT now();
