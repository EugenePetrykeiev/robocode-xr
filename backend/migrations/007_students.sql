CREATE SEQUENCE student_public_number START 100001;
CREATE TABLE students (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 public_id text NOT NULL UNIQUE DEFAULT ('RX-' || nextval('student_public_number')::text),
 class_id uuid NOT NULL REFERENCES teacher_classes(id) ON DELETE CASCADE,
 first_name text NOT NULL CHECK (char_length(first_name) BETWEEN 1 AND 100),
 last_name text NOT NULL CHECK (char_length(last_name) BETWEEN 1 AND 100),
 deleted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX students_class ON students (class_id, created_at) WHERE deleted_at IS NULL;
CREATE INDEX students_name ON students (lower(first_name), lower(last_name)) WHERE deleted_at IS NULL;
CREATE TABLE student_levels (
 student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
 level smallint NOT NULL CHECK (level BETWEEN 1 AND 16),
 is_open boolean NOT NULL DEFAULT false,
 completed boolean NOT NULL DEFAULT false,
 PRIMARY KEY (student_id, level)
);
CREATE TABLE student_sessions (
 student_id uuid PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
 token_hash bytea NOT NULL UNIQUE,
 expires_at timestamptz NOT NULL,
 last_seen timestamptz NOT NULL DEFAULT now(),
 last_action timestamptz NOT NULL DEFAULT now(),
 location text NOT NULL DEFAULT 'menu',
 activity text
);
CREATE TABLE unity_attempts (
 address text PRIMARY KEY,
 attempts integer NOT NULL,
 reset_at timestamptz NOT NULL
);
CREATE TABLE teacher_class_imports (
 teacher_id uuid NOT NULL REFERENCES teachers(id),
 legacy_id uuid NOT NULL,
 class_id uuid NOT NULL REFERENCES teacher_classes(id) ON DELETE CASCADE,
 PRIMARY KEY (teacher_id, legacy_id)
);

ALTER TABLE teacher_classes ADD COLUMN legacy_snapshot jsonb;
