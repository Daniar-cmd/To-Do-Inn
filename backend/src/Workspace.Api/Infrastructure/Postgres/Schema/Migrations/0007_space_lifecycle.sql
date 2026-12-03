ALTER TABLE public.personal_spaces
    ADD COLUMN is_original boolean NOT NULL DEFAULT false,
    ADD COLUMN delete_mode text CHECK (delete_mode IN ('delayed', 'immediate')),
    ADD COLUMN delete_at timestamptz,
    ADD COLUMN purged_at timestamptz,
    ALTER COLUMN accent DROP NOT NULL,
    ADD CONSTRAINT personal_spaces_deletion_pair CHECK ((delete_mode IS NULL) = (delete_at IS NULL)),
    ADD CONSTRAINT personal_spaces_original_tombstone CHECK (purged_at IS NULL OR is_original AND delete_at IS NOT NULL);

CREATE UNIQUE INDEX personal_spaces_one_original_idx ON public.personal_spaces (user_id) WHERE is_original;
CREATE INDEX personal_spaces_cleanup_idx ON public.personal_spaces (delete_at, id) WHERE delete_at IS NOT NULL AND purged_at IS NULL;

CREATE VIEW public.active_workspace_boards WITH (security_invoker = true) AS
    SELECT b.*
    FROM public.boards b
    WHERE b.corporate_account_id IS NOT NULL OR NOT EXISTS (
        SELECT 1 FROM public.personal_spaces s
        WHERE s.user_id = b.user_id
            AND (s.id = b.personal_space_id OR b.personal_space_id IS NULL AND s.is_original)
            AND (s.delete_mode = 'immediate' OR s.delete_at <= statement_timestamp())
    );
