ALTER TABLE public.tasks
    DROP CONSTRAINT tasks_list_user_board_fkey,
    ADD CONSTRAINT tasks_list_user_board_fkey
        FOREIGN KEY (list_id, user_id, board_id)
        REFERENCES public.task_lists(id, user_id, board_id)
        ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE;
