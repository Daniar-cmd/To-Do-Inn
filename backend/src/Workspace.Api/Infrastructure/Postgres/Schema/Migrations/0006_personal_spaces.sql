CREATE TABLE public.personal_spaces (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
    description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 240),
    icon text NOT NULL,
    icon_svg text,
    accent text NOT NULL CHECK (accent = 'monochrome' OR accent ~ '^#[0-9a-f]{6}$'),
    UNIQUE (id, user_id)
);

CREATE INDEX personal_spaces_user_idx ON public.personal_spaces (user_id, id);

ALTER TABLE public.boards
    ADD COLUMN personal_space_id bigint,
    ADD CONSTRAINT boards_personal_space_owner_fkey FOREIGN KEY (personal_space_id, user_id)
        REFERENCES public.personal_spaces (id, user_id) ON DELETE CASCADE,
    ADD CONSTRAINT boards_one_space_kind CHECK (personal_space_id IS NULL OR corporate_account_id IS NULL),
    DROP CONSTRAINT boards_user_id_name_key;

CREATE UNIQUE INDEX boards_existing_space_name_idx ON public.boards (user_id, name) WHERE personal_space_id IS NULL;
CREATE UNIQUE INDEX boards_personal_space_name_idx ON public.boards (personal_space_id, name) WHERE personal_space_id IS NOT NULL;

ALTER TABLE public.user_flags
    ADD COLUMN personal_space_id bigint,
    ADD CONSTRAINT user_flags_personal_space_owner_fkey FOREIGN KEY (personal_space_id, user_id)
        REFERENCES public.personal_spaces (id, user_id) ON DELETE CASCADE,
    ADD CONSTRAINT user_flags_one_space_kind CHECK (personal_space_id IS NULL OR corporate_account_id IS NULL);

ALTER TABLE public.workspace_list_trash
    ADD COLUMN personal_space_id bigint REFERENCES public.personal_spaces(id) ON DELETE CASCADE;

CREATE OR REPLACE VIEW public.workspace_board_flags WITH (security_invoker = true) AS
    SELECT b.id AS board_id, f.id, f.name, f.color
    FROM public.boards b
    JOIN public.user_flags f ON
        (b.corporate_account_id IS NULL AND f.corporate_account_id IS NULL AND f.user_id = b.user_id
         AND f.personal_space_id IS NOT DISTINCT FROM b.personal_space_id)
        OR f.corporate_account_id = b.corporate_account_id;
