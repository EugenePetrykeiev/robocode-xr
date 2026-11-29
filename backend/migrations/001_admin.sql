CREATE TABLE administrators (
    id integer PRIMARY KEY CHECK (id = 1),
    login text NOT NULL,
    password_hash text NOT NULL
);

CREATE TABLE admin_sessions (
    token_hash bytea PRIMARY KEY,
    admin_id integer NOT NULL REFERENCES administrators(id),
    expires_at timestamptz NOT NULL
);

CREATE TABLE admin_login_attempts (
    address text PRIMARY KEY,
    attempts integer NOT NULL,
    reset_at timestamptz NOT NULL
);

CREATE TABLE licenses (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company varchar(50) NOT NULL CHECK (btrim(company) <> ''),
    teacher_email text NOT NULL CHECK (teacher_email = lower(teacher_email)),
    seats integer NOT NULL CHECK (seats BETWEEN 1 AND 100),
    expires_on date,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    archived_at timestamptz,
    archive_reason text CHECK (archive_reason IN ('revoked', 'expired')),
    CHECK ((archived_at IS NULL) = (archive_reason IS NULL))
);

CREATE UNIQUE INDEX licenses_current_email
    ON licenses (teacher_email) WHERE archived_at IS NULL;
CREATE INDEX licenses_current_expiry
    ON licenses (expires_on) WHERE archived_at IS NULL;

CREATE TABLE license_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    license_id integer NOT NULL REFERENCES licenses(id),
    action text NOT NULL CHECK (action IN ('created', 'updated', 'revoked')),
    actor_login text NOT NULL,
    occurred_at timestamptz NOT NULL,
    company varchar(50) NOT NULL,
    teacher_email text NOT NULL,
    seats integer NOT NULL,
    expires_on date
);

CREATE INDEX license_events_timeline ON license_events (license_id, occurred_at, id);
