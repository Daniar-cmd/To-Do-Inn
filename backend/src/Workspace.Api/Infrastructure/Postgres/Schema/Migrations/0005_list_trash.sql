CREATE TABLE public.workspace_list_trash (
    list_id bigint PRIMARY KEY,
    board_id bigint NOT NULL,
    board_name text NOT NULL,
    owner_id bigint NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    deleted_by bigint NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    corporate_account_id bigint REFERENCES public.corporate_accounts(id) ON DELETE CASCADE,
    deleted_at timestamptz NOT NULL DEFAULT now(),
    snapshot jsonb NOT NULL
);

CREATE INDEX workspace_list_trash_scope_idx
    ON public.workspace_list_trash(deleted_by, corporate_account_id, deleted_at DESC, list_id DESC);
CREATE INDEX workspace_list_trash_owner_idx ON public.workspace_list_trash(owner_id);
