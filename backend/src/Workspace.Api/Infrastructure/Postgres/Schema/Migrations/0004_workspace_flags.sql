ALTER TABLE public.user_flags
    ADD COLUMN corporate_account_id bigint REFERENCES public.corporate_accounts(id) ON DELETE CASCADE;

UPDATE public.user_flags f SET corporate_account_id = b.corporate_account_id
FROM public.boards b WHERE b.id = f.board_id AND b.corporate_account_id IS NOT NULL;

-- Keep existing IDs and associations. The original board is optional once a flag belongs to the space.
ALTER TABLE public.user_flags
    ALTER COLUMN board_id DROP NOT NULL,
    DROP CONSTRAINT user_flags_board_id_user_id_fkey,
    ADD CONSTRAINT user_flags_origin_board_fkey FOREIGN KEY (board_id, user_id)
        REFERENCES public.boards(id, user_id) ON DELETE SET NULL (board_id);

ALTER TABLE public.task_lists
    DROP CONSTRAINT task_lists_flag_board_fkey,
    ADD CONSTRAINT task_lists_flag_fkey FOREIGN KEY (flag_id) REFERENCES public.user_flags(id) ON DELETE SET NULL;
ALTER TABLE public.tasks
    DROP CONSTRAINT tasks_flag_user_board_fkey,
    ADD CONSTRAINT tasks_flag_fkey FOREIGN KEY (flag_id) REFERENCES public.user_flags(id) ON DELETE SET NULL;
ALTER TABLE public.notes
    DROP CONSTRAINT notes_flag_board_fkey,
    ADD CONSTRAINT notes_flag_fkey FOREIGN KEY (flag_id) REFERENCES public.user_flags(id) ON DELETE SET NULL;

CREATE INDEX user_flags_personal_space_idx ON public.user_flags(user_id) WHERE corporate_account_id IS NULL;
CREATE INDEX user_flags_organization_space_idx ON public.user_flags(corporate_account_id) WHERE corporate_account_id IS NOT NULL;

CREATE VIEW public.workspace_board_flags WITH (security_invoker = true) AS
    SELECT b.id AS board_id, f.id, f.name, f.color
    FROM public.boards b
    JOIN public.user_flags f ON
        (b.corporate_account_id IS NULL AND f.corporate_account_id IS NULL AND f.user_id = b.user_id)
        OR f.corporate_account_id = b.corporate_account_id;

CREATE FUNCTION public.check_workspace_flag_space() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.flag_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.workspace_board_flags
        WHERE board_id = NEW.board_id AND id = NEW.flag_id
    ) THEN
        RAISE EXCEPTION 'Flag does not belong to the board space' USING ERRCODE = '23503';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER task_lists_flag_space BEFORE INSERT OR UPDATE OF flag_id, board_id
    ON public.task_lists FOR EACH ROW EXECUTE FUNCTION public.check_workspace_flag_space();
CREATE TRIGGER tasks_flag_space BEFORE INSERT OR UPDATE OF flag_id, board_id
    ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.check_workspace_flag_space();
CREATE TRIGGER notes_flag_space BEFORE INSERT OR UPDATE OF flag_id, board_id
    ON public.notes FOR EACH ROW EXECUTE FUNCTION public.check_workspace_flag_space();
