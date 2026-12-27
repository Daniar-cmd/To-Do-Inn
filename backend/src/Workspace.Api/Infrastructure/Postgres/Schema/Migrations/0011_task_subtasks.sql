ALTER TABLE public.tasks
    ADD COLUMN parent_task_id bigint,
    ADD CONSTRAINT tasks_parent_task_fkey FOREIGN KEY (parent_task_id)
        REFERENCES public.tasks(id) ON DELETE CASCADE;

CREATE INDEX tasks_parent_task_idx ON public.tasks(parent_task_id)
    WHERE parent_task_id IS NOT NULL;
