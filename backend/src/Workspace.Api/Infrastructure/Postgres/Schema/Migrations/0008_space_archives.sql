ALTER TABLE public.personal_spaces
    ADD COLUMN created_at timestamptz,
    ADD COLUMN archived_at timestamptz,
    ADD COLUMN archive_reason text NOT NULL DEFAULT '' CHECK (char_length(archive_reason) <= 240),
    ADD CONSTRAINT personal_spaces_archive_or_delete CHECK (archived_at IS NULL OR delete_at IS NULL);

UPDATE public.personal_spaces s SET created_at = COALESCE((
    SELECT min(b.created_at) FROM public.boards b
    WHERE b.user_id = s.user_id AND b.corporate_account_id IS NULL
      AND (b.personal_space_id = s.id OR s.is_original AND b.personal_space_id IS NULL)
), CURRENT_TIMESTAMP);

ALTER TABLE public.personal_spaces
    ALTER COLUMN created_at SET DEFAULT CURRENT_TIMESTAMP,
    ALTER COLUMN created_at SET NOT NULL;

CREATE INDEX personal_spaces_archived_idx ON public.personal_spaces (user_id, archived_at)
    WHERE archived_at IS NOT NULL;
