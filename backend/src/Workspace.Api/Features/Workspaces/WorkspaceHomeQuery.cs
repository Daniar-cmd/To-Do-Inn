namespace Workspace.Api.Features.Workspaces;

internal static partial class WorkspaceReadEndpoint
{
    private const string HomeSql = """
        , home_boards AS (
            SELECT b.id, b.user_id, b.name
            FROM accessible_boards b
            JOIN selected s ON s.corporate_account_id IS NOT DISTINCT FROM b.corporate_account_id
                AND s.personal_space_id IS NOT DISTINCT FROM b.personal_space_id
        ), home_lists AS (
            SELECT l.id, l.user_id, l.board_id, l.name, l.theme, b.name AS board_name
            FROM task_lists l JOIN home_boards b ON b.id = l.board_id AND b.user_id = l.user_id
        ), home_tasks AS (
            SELECT t.id, t.title, t.is_completed, t.created_at, t.due_date, t.deadline,
                (MIN(t.created_at) OVER (PARTITION BY t.repeat_series_id) AT TIME ZONE 'Europe/Moscow')::date AS series_created,
                t.parent_task_id, t.repeat_series_id, t.repeat_sequence, t.repeat_anchor_date, t.repeat_interval,
                t.scheduled_time, t.duration_minutes, t.description, l.board_id, l.board_name, l.theme AS list_theme, l.name AS list_name
            FROM tasks t JOIN home_lists l ON l.id = t.list_id AND l.board_id = t.board_id AND l.user_id = t.user_id
        ), recent_tasks AS (
            SELECT * FROM home_tasks WHERE NOT is_completed ORDER BY created_at DESC, id DESC LIMIT 5
        ), calendar_events AS (
            SELECT t.id, t.title, t.board_id, t.board_name, t.description, t.list_theme, d.day, d.is_deadline, t.scheduled_time AS time, t.duration_minutes,
                COALESCE(t.repeat_sequence > 0, false) AS is_repeat, false AS is_projected, t.is_completed, t.repeat_interval, t.parent_task_id
            FROM home_tasks t
            CROSS JOIN LATERAL (VALUES (t.due_date, false), (t.deadline, true)) AS d(day, is_deadline)
            WHERE (t.repeat_sequence = 0 OR d.day >= t.series_created)
              AND (d.is_deadline OR t.deadline IS DISTINCT FROM t.due_date)
              AND (d.day >= @grid_start AND d.day < @grid_end
                   OR d.day >= @current_week AND d.day < @current_week + 7)
        ), latest_series AS (
            SELECT DISTINCT ON (repeat_series_id) * FROM home_tasks
            WHERE repeat_series_id IS NOT NULL AND repeat_interval IS NOT NULL AND repeat_anchor_date IS NOT NULL
            ORDER BY repeat_series_id, repeat_sequence DESC
        ), projected_events AS (
            SELECT t.id, t.title, t.board_id, t.board_name, t.description, t.list_theme,
                candidate.day, t.deadline IS NOT NULL AS is_deadline, t.scheduled_time AS time,
                t.duration_minutes, true AS is_repeat, true AS is_projected, false AS is_completed, t.repeat_interval, t.parent_task_id
            FROM latest_series t
            CROSS JOIN LATERAL generate_series(0, @grid_end::date - @grid_start::date - 1) AS grid(offset_days)
            CROSS JOIN LATERAL (SELECT @grid_start::date + grid.offset_days AS day) candidate
            CROSS JOIN LATERAL (
                SELECT candidate.day - t.repeat_anchor_date AS days,
                    (EXTRACT(YEAR FROM candidate.day) - EXTRACT(YEAR FROM t.repeat_anchor_date))::int AS years,
                    (EXTRACT(MONTH FROM candidate.day) - EXTRACT(MONTH FROM t.repeat_anchor_date))::int AS months
            ) distance
            WHERE NOT t.is_completed AND candidate.day >= t.series_created
              AND candidate.day > COALESCE(t.due_date, t.deadline)
              AND candidate.day > t.repeat_anchor_date
              AND CASE t.repeat_interval
                WHEN 'daily' THEN distance.days > t.repeat_sequence
                WHEN 'weekly' THEN distance.days % 7 = 0 AND distance.days / 7 > t.repeat_sequence
                WHEN 'monthly' THEN distance.years * 12 + distance.months > t.repeat_sequence
                    AND candidate.day = (t.repeat_anchor_date + make_interval(months => distance.years * 12 + distance.months))::date
                WHEN 'yearly' THEN distance.years > t.repeat_sequence
                    AND candidate.day = (t.repeat_anchor_date + make_interval(years => distance.years))::date
                ELSE false
              END
              AND NOT EXISTS (
                SELECT 1 FROM home_tasks existing WHERE existing.repeat_series_id = t.repeat_series_id
                    AND candidate.day IN (existing.due_date, existing.deadline)
              )
        ), displayed_events AS (
            SELECT * FROM calendar_events UNION ALL SELECT * FROM projected_events
        ), week_plan AS (
            SELECT id, is_completed FROM home_tasks
            WHERE (due_date >= @current_week AND due_date < @current_week + 7)
               OR (deadline >= @current_week AND deadline < @current_week + 7)
        ), workspace_result AS (
            SELECT jsonb_build_object('success', true, 'data', jsonb_build_object(
                'first_name', (SELECT first_name FROM users WHERE id = @user_id),
                'task_count', (SELECT COUNT(*) FROM home_tasks WHERE NOT is_completed),
                'event_count', (SELECT COUNT(*) FROM calendar_events
                    WHERE NOT is_completed AND day >= @current_week AND day < @current_week + 7),
                'week_planned_count', (SELECT COUNT(*) FROM week_plan),
                'week_completed_count', (SELECT COUNT(*) FROM week_plan WHERE is_completed),
                'recent_tasks', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                    'id', t.id, 'title', t.title, 'list_name', t.list_name,
                    'counts_for_week', EXISTS (SELECT 1 FROM week_plan w WHERE w.id = t.id),
                    'week_event_count', (SELECT COUNT(*) FROM calendar_events e
                        WHERE e.id = t.id AND e.day >= @current_week AND e.day < @current_week + 7),
                    'created_at', t.created_at
                ) ORDER BY t.created_at DESC, t.id DESC) FROM recent_tasks t), '[]'::jsonb),
                'events', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                    'id', id, 'title', title, 'date', day, 'time', time::text, 'duration_minutes', duration_minutes, 'is_deadline', is_deadline,
                    'parent_task_id', parent_task_id, 'is_completed', is_completed, 'repeat_interval', repeat_interval, 'is_repeat', is_repeat, 'is_projected', is_projected, 'board_id', board_id, 'board_name', board_name, 'description', description, 'list_theme', list_theme
                ) ORDER BY day, time NULLS LAST, id) FROM displayed_events
                    WHERE day >= @grid_start AND day < @grid_end), '[]'::jsonb)
            ))::text AS payload FROM selected
        )
        """;
}
