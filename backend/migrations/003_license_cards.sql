ALTER TABLE licenses ADD COLUMN uuid uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX licenses_uuid_unique ON licenses (uuid);
ALTER TABLE licenses ADD COLUMN leader_name text;
ALTER TABLE licenses ADD COLUMN leader_email text;
ALTER TABLE licenses ADD COLUMN leader_phone text;
ALTER TABLE licenses ADD COLUMN countries text[];
ALTER TABLE licenses ADD COLUMN recipient_name text;
ALTER TABLE licenses ADD COLUMN recipient_email text;
UPDATE licenses SET leader_email = teacher_email;

CREATE TABLE license_activity (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    license_id integer NOT NULL REFERENCES licenses(id),
    actor_login text NOT NULL,
    action text NOT NULL,
    event_id bigint UNIQUE REFERENCES license_events(id),
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    changes jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX license_activity_order ON license_activity (license_id, occurred_at, id);

CREATE TABLE license_messages (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    license_id integer NOT NULL REFERENCES licenses(id),
    email text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('password_setup', 'license_assigned')),
    status text NOT NULL CHECK (status IN ('sent', 'failed')),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    error text,
    body text NOT NULL
);
CREATE INDEX license_messages_order ON license_messages (license_id, id);

CREATE TABLE license_card_requests (
    request_key uuid PRIMARY KEY,
    payload_hash text NOT NULL,
    license_id integer NOT NULL REFERENCES licenses(id)
);
