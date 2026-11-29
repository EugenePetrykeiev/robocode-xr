CREATE TABLE teacher_classes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    license_id integer NOT NULL REFERENCES licenses(id),
    teacher_id uuid NOT NULL REFERENCES teachers(id),
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 32),
    seats integer NOT NULL CHECK (seats > 0),
    pin text NOT NULL UNIQUE CHECK (pin ~ '^[0-9]{6}$'),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX teacher_classes_license ON teacher_classes (license_id);
CREATE INDEX teacher_classes_owner ON teacher_classes (teacher_id, created_at DESC, id);
