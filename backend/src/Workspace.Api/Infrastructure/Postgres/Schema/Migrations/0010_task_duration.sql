ALTER TABLE public.tasks
    ADD COLUMN duration_minutes integer,
    ADD CONSTRAINT task_duration_requires_schedule CHECK (
        duration_minutes IS NULL OR (
            duration_minutes BETWEEN 1 AND 1440
            AND scheduled_time IS NOT NULL
            AND (due_date IS NOT NULL OR deadline IS NOT NULL)
        )
    );
