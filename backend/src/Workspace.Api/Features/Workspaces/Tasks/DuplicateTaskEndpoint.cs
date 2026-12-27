using System.Data;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Workspace.Api.Features.Workspaces.Tasks;

internal static partial class DuplicateTaskEndpoint
{
    internal static async Task<IResult> Duplicate(HttpContext context, IConfiguration configuration,
        ILoggerFactory loggerFactory, JsonElement input)
    {
        var id = WorkspacePreviewEndpoint.Id(input, "task_id", 0);
        if (id is not > 0) return Error(422, "Выберите задачу.");
        var connectionString = configuration.GetConnectionString("Workspace");
        if (string.IsNullOrWhiteSpace(connectionString)) return Error(503, "Сервис задач временно недоступен.");
        var cancellation = context.RequestAborted;
        var actor = WorkspaceActor.From(context);
        try
        {
            await using var connection = new NpgsqlConnection(connectionString);
            await connection.OpenAsync(cancellation);
            await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellation);
            if (!await actor.CheckWriteSession(transaction, cancellation)) return Error(401, "Требуется войти в аккаунт.");
            long listId;
            await using (var find = new NpgsqlCommand("""
                SELECT t.list_id FROM tasks t
                JOIN task_lists l ON l.id = t.list_id AND l.user_id = t.user_id
                JOIN active_workspace_boards b ON b.id = l.board_id AND b.user_id = l.user_id
                WHERE t.id = @id AND (
                    b.corporate_account_id IS NULL AND b.user_id = @actor OR EXISTS (
                        SELECT 1 FROM corporate_account_members m WHERE m.corporate_account_id = b.corporate_account_id
                            AND m.user_id = @actor AND m.accepted_at IS NOT NULL
                    )
                )
                """, connection, transaction))
            {
                find.Parameters.AddWithValue("id", id.Value);
                find.Parameters.AddWithValue("actor", actor.Id);
                if (await find.ExecuteScalarAsync(cancellation) is not long found)
                    return Error(404, "Задача не найдена.");
                listId = found;
            }
            await using (var listLock = new NpgsqlCommand("SELECT pg_advisory_xact_lock(@list)", connection, transaction))
            {
                listLock.Parameters.AddWithValue("list", listId);
                await listLock.ExecuteNonQueryAsync(cancellation);
            }
            string title;
            long? parentId;
            await using (var find = new NpgsqlCommand("SELECT title, parent_task_id FROM tasks WHERE id = @id AND list_id = @list FOR UPDATE", connection, transaction))
            {
                find.Parameters.AddWithValue("id", id.Value);
                find.Parameters.AddWithValue("list", listId);
                await using var reader = await find.ExecuteReaderAsync(cancellation);
                if (!await reader.ReadAsync(cancellation)) return Error(404, "Задача не найдена.");
                title = reader.GetString(0);
                parentId = reader.IsDBNull(1) ? null : reader.GetInt64(1);
            }
            var names = new HashSet<string>(StringComparer.Ordinal);
            await using (var findNames = new NpgsqlCommand("SELECT title FROM tasks WHERE list_id = @list AND parent_task_id IS NOT DISTINCT FROM @parent", connection, transaction))
            {
                findNames.Parameters.AddWithValue("list", listId);
                findNames.Parameters.AddWithValue("parent", (object?)parentId ?? DBNull.Value);
                await using var reader = await findNames.ExecuteReaderAsync(cancellation);
                while (await reader.ReadAsync(cancellation)) names.Add(reader.GetString(0));
            }
            var match = NumberedCopy().Match(title);
            var stem = match.Success && names.Contains(match.Groups[1].Value) ? match.Groups[1].Value : title;
            string name;
            for (long number = 1; ; number++)
            {
                var suffix = $" ({number})";
                name = string.Concat(stem.EnumerateRunes().Take(240 - suffix.Length).Select(rune => rune.ToString())) + suffix;
                if (!names.Contains(name)) break;
            }
            var newId = await Copy(connection, transaction, id.Value, listId, parentId, name, cancellation);
            if (parentId is null)
            {
                var children = new List<(long Id, string Title)>();
                await using (var findChildren = new NpgsqlCommand("SELECT id, title FROM tasks WHERE parent_task_id = @id ORDER BY sort_order, id", connection, transaction))
                {
                    findChildren.Parameters.AddWithValue("id", id.Value);
                    await using var reader = await findChildren.ExecuteReaderAsync(cancellation);
                    while (await reader.ReadAsync(cancellation)) children.Add((reader.GetInt64(0), reader.GetString(1)));
                }
                foreach (var child in children)
                    await Copy(connection, transaction, child.Id, listId, newId, child.Title, cancellation);
            }
            await transaction.CommitAsync(cancellation);
            return Results.Json(new { success = true, data = new { task_id = newId, title = name } }, statusCode: 201);
        }
        catch (Exception exception) when (exception is NpgsqlException or TimeoutException)
        {
            loggerFactory.CreateLogger(nameof(DuplicateTaskEndpoint)).LogError(exception, "Task duplication failed");
            return Error(503, "Не удалось дублировать задачу. Попробуйте позже.");
        }
    }

    private static async Task<long> Copy(NpgsqlConnection connection, NpgsqlTransaction transaction, long sourceId,
        long listId, long? parentId, string title, CancellationToken cancellation)
    {
        await using var copy = new NpgsqlCommand("""
            INSERT INTO tasks (list_id, user_id, title, sort_order, is_completed, board_id, description,
                is_important, flag_id, due_date, location, scheduled_time, duration_minutes, is_urgent, deadline, urgency,
                repeat_interval, repeat_series_id, repeat_anchor_date, repeat_sequence, parent_task_id)
            SELECT t.list_id, t.user_id, @title,
                (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM tasks WHERE list_id = @list),
                t.is_completed, t.board_id, t.description, t.is_important, t.flag_id, t.due_date,
                t.location, t.scheduled_time, t.duration_minutes, t.is_urgent, t.deadline, t.urgency, t.repeat_interval,
                CASE WHEN t.repeat_series_id IS NULL THEN NULL ELSE gen_random_uuid() END,
                t.repeat_anchor_date, t.repeat_sequence, @parent
            FROM tasks t WHERE t.id = @source AND t.list_id = @list RETURNING id
            """, connection, transaction);
        copy.Parameters.AddWithValue("source", sourceId);
        copy.Parameters.AddWithValue("list", listId);
        copy.Parameters.AddWithValue("parent", (object?)parentId ?? DBNull.Value);
        copy.Parameters.AddWithValue("title", title);
        return (long)(await copy.ExecuteScalarAsync(cancellation))!;
    }

    private static IResult Error(int status, string message) =>
        Results.Json(new { success = false, error = message }, statusCode: status);

    [GeneratedRegex("^(.+) \\(([1-9][0-9]*)\\)$", RegexOptions.CultureInvariant)]
    private static partial Regex NumberedCopy();
}
