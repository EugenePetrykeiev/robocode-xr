CREATE TABLE teachers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text UNIQUE NOT NULL CHECK (email = lower(email)),
    password_hash text NOT NULL
);

CREATE TABLE teacher_sessions (
    token_hash bytea PRIMARY KEY,
    teacher_id uuid NOT NULL REFERENCES teachers(id),
    license_id integer NOT NULL REFERENCES licenses(id),
    expires_at timestamptz NOT NULL
);

CREATE INDEX teacher_sessions_teacher ON teacher_sessions (teacher_id);
CREATE INDEX teacher_sessions_license ON teacher_sessions (license_id);

CREATE TABLE teacher_password_links (
    license_id integer PRIMARY KEY REFERENCES licenses(id),
    token_hash bytea UNIQUE NOT NULL,
    email text NOT NULL,
    expires_at timestamptz NOT NULL
);

CREATE TABLE teacher_login_attempts (
    address text PRIMARY KEY,
    attempts integer NOT NULL,
    reset_at timestamptz NOT NULL
);
