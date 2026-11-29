CREATE TABLE teacher_first_logins (
    teacher_id uuid PRIMARY KEY REFERENCES teachers(id) ON DELETE CASCADE
);

INSERT INTO teacher_first_logins (teacher_id)
SELECT DISTINCT teacher_id FROM teacher_sessions
ON CONFLICT DO NOTHING;
