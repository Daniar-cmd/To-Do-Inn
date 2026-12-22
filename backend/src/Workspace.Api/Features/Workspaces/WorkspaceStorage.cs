namespace Workspace.Api.Features.Workspaces;

internal static class WorkspaceStorage
{
    // Count owned content once even when a board is shared. Count image bytes before PostgreSQL compression.
    internal const string SelectSql = """
        SELECT jsonb_build_object('quota_bytes', 104857600, 'used_bytes', COALESCE(SUM(bytes), 0))
        FROM (
            SELECT pg_column_size(ROW(b.id, b.name, b.description, b.board_type)) AS bytes
            FROM boards b WHERE b.user_id = @user_id
            UNION ALL
            SELECT pg_column_size(ROW(l.id, l.name, l.description, l.theme, l.due_date, l.flag_id))
            FROM task_lists l WHERE l.user_id = @user_id
            UNION ALL
            SELECT pg_column_size(ROW(t.id, t.title, t.description, t.location, t.flag_id,
                t.due_date, t.deadline, t.scheduled_time, t.duration_minutes, t.repeat_interval))
            FROM tasks t WHERE t.user_id = @user_id
            UNION ALL
            SELECT pg_column_size(t.snapshot) FROM workspace_list_trash t WHERE t.owner_id = @user_id
            UNION ALL
            SELECT pg_column_size(ROW(n.id, n.title, n.body, n.annotation, n.theme, n.flag_id))
                + COALESCE(octet_length(n.image_data), 0)
            FROM notes n WHERE n.user_id = @user_id
            UNION ALL
            SELECT pg_column_size(ROW(f.id, f.name, f.color))
            FROM user_flags f WHERE f.user_id = @user_id
            UNION ALL
            SELECT COALESCE(octet_length(u.avatar_data), 0) FROM users u WHERE u.id = @user_id
            UNION ALL
            SELECT COALESCE(octet_length(a.avatar_data), 0) FROM corporate_accounts a WHERE a.created_by_user_id = @user_id
        ) AS usage
        """;
}
