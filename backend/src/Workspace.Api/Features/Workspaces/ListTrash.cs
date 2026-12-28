namespace Workspace.Api.Features.Workspaces;

internal static class ListTrash
{
    // Snapshot the task rows actually removed, including updates committed before their delete lock.
    internal const string ArchiveSql = """
        WITH removed_tasks AS (
            DELETE FROM tasks WHERE list_id = @id RETURNING *
        )
        INSERT INTO workspace_list_trash (list_id, board_id, board_name, owner_id, deleted_by,
            corporate_account_id, personal_space_id, snapshot)
        SELECT l.id, b.id, b.name, l.user_id, @user_id, b.corporate_account_id, b.personal_space_id, jsonb_build_object(
            'list', to_jsonb(l),
            'tasks', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.sort_order, t.id)
                FROM removed_tasks t), '[]'::jsonb)
        )
        FROM task_lists l JOIN boards b ON b.id = l.board_id AND b.user_id = l.user_id
        WHERE l.id = @id
        """;

    internal const string ReadSql = """
        , workspace_result AS (
            SELECT jsonb_build_object('success', true, 'data', jsonb_build_object(
                'lists', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', t.list_id, 'name', t.snapshot->'list'->>'name', 'board_name', t.board_name,
                        'deleted_at', t.deleted_at, 'task_count', jsonb_array_length(t.snapshot->'tasks'),
                        'list', to_jsonb(l) || jsonb_build_object('flag',
                            CASE WHEN lf.id IS NOT NULL THEN jsonb_build_object('id', lf.id, 'name', lf.name, 'color', lf.color) END),
                        'tasks', COALESCE((
                            SELECT jsonb_agg(to_jsonb(task) || jsonb_build_object('flag',
                                CASE WHEN tf.id IS NOT NULL THEN jsonb_build_object('id', tf.id, 'name', tf.name, 'color', tf.color) END)
                                ORDER BY saved.ordinality)
                            FROM jsonb_array_elements(t.snapshot->'tasks') WITH ORDINALITY AS saved(value, ordinality)
                            CROSS JOIN LATERAL jsonb_to_record(saved.value) AS task(
                                id bigint, list_id bigint, title text, description text, is_completed boolean,
                                is_important boolean, urgency int, due_date text, deadline text, location text,
                                scheduled_time text, duration_minutes int, repeat_interval text)
                            LEFT JOIN user_flags tf ON tf.id = (saved.value->>'flag_id')::bigint
                                AND tf.corporate_account_id IS NOT DISTINCT FROM t.corporate_account_id
                                AND tf.personal_space_id IS NOT DISTINCT FROM t.personal_space_id
                                AND (t.corporate_account_id IS NOT NULL OR tf.user_id = t.owner_id)
                        ), '[]'::jsonb)
                    ) ORDER BY t.deleted_at DESC, t.list_id DESC)
                    FROM workspace_list_trash t
                    CROSS JOIN LATERAL jsonb_to_record(t.snapshot->'list') AS l(
                        id bigint, board_id bigint, name text, description text, created_at text, due_date text,
                        is_important boolean, is_pinned boolean, sort_order int, theme text)
                    LEFT JOIN user_flags lf ON lf.id = (t.snapshot->'list'->>'flag_id')::bigint
                        AND lf.corporate_account_id IS NOT DISTINCT FROM t.corporate_account_id
                        AND lf.personal_space_id IS NOT DISTINCT FROM t.personal_space_id
                        AND (t.corporate_account_id IS NOT NULL OR lf.user_id = t.owner_id)
                    WHERE t.deleted_by = @user_id
                        AND EXISTS (SELECT 1 FROM scope_boards a
                            WHERE a.corporate_account_id IS NOT DISTINCT FROM t.corporate_account_id
                              AND a.personal_space_id IS NOT DISTINCT FROM t.personal_space_id)
                ), '[]'::jsonb)
            ))::text AS payload FROM selected b
        )
        """;

    internal const string ClearSql = """
        DELETE FROM workspace_list_trash
        WHERE deleted_by = @user_id
            AND corporate_account_id IS NOT DISTINCT FROM @organization
            AND personal_space_id IS NOT DISTINCT FROM @space
        """;
}
