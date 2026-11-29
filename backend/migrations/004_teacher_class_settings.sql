CREATE TABLE teacher_class_settings (
    teacher_id uuid NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
    class_id uuid NOT NULL,
    usage text[] NOT NULL,
    custom_usage text,
    age_categories text[] NOT NULL,
    PRIMARY KEY (teacher_id, class_id)
);
