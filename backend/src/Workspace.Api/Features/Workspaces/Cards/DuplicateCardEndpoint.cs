using System.Data;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;
using Workspace.Api.Features.Workspaces.Tasks;

namespace Workspace.Api.Features.Workspaces.Cards;

internal static partial class DuplicateCardEndpoint
{
    private sealed record Source(long BoardId, string Name);

    internal static async Task<IResult> Duplicate(HttpContext context, IConfiguration configuration,
        ILoggerFactory loggerFactory, JsonElement input, bool note)
    {
        var id = WorkspacePreviewEndpoint.Id(input, note ? "note_id" : "list_id", 0);
        if (id is not > 0) return Error(422, note ? "Выберите заметку." : "Выберите список.");
        var connectionString = configuration.GetConnectionString("Workspace");
        if (string.IsNullOrWhiteSpace(connectionString)) return Error(503, "Рабочее пространство временно недоступно.");
        var cancellation = context.RequestAborted;
        var actor = WorkspaceActor.From(context);
        try
        {
            await using var connection = new NpgsqlConnection(connectionString);
            await connection.OpenAsync(cancellation);
            await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellation);
            if (!await actor.CheckWriteSession(transaction, cancellation)) return Error(401, "Требуется войти в аккаунт.");

            var table = note ? "notes" : "task_lists";
            var title = note ? "title" : "name";
            Source? source;
            await using (var read = new NpgsqlCommand($"""
                SELECT item.board_id, item.{title} FROM {table} item
                JOIN active_workspace_boards b ON b.id = item.board_id AND b.user_id = item.user_id
                LEFT JOIN corporate_account_members m ON m.corporate_account_id = b.corporate_account_id
                    AND m.user_id = @actor AND m.accepted_at IS NOT NULL
                WHERE item.id = @id AND (
                    b.corporate_account_id IS NULL AND b.user_id = @actor OR m.user_id IS NOT NULL
                ) AND NOT EXISTS (
                    SELECT 1 FROM personal_spaces s WHERE s.user_id = b.user_id
                        AND (s.id = b.personal_space_id OR b.personal_space_id IS NULL AND s.is_original)
                        AND (s.delete_at IS NOT NULL OR s.archived_at IS NOT NULL OR s.purged_at IS NOT NULL)
                ) FOR UPDATE OF item
                """, connection, transaction))
            {
                read.Parameters.AddWithValue("actor", actor.Id);
                read.Parameters.AddWithValue("id", id.Value);
                await using var reader = await read.ExecuteReaderAsync(cancellation);
                source = await reader.ReadAsync(cancellation) ? new Source(reader.GetInt64(0), reader.GetString(1)) : null;
            }
            if (source is null) return Error(404, note ? "Заметка не найдена." : "Список не найден.");

            // Read committed observes the previous duplicate after this board-wide lock is released.
            await using (var nameLock = new NpgsqlCommand("SELECT pg_advisory_xact_lock(8105, hashint8(@board))", connection, transaction))
            {
                nameLock.Parameters.AddWithValue("board", source.BoardId);
                await nameLock.ExecuteNonQueryAsync(cancellation);
            }
            var names = new HashSet<string>(StringComparer.Ordinal);
            await using (var readNames = new NpgsqlCommand($"SELECT {title} FROM {table} WHERE board_id = @board", connection, transaction))
            {
                readNames.Parameters.AddWithValue("board", source.BoardId);
                await using var reader = await readNames.ExecuteReaderAsync(cancellation);
                while (await reader.ReadAsync(cancellation)) names.Add(reader.GetString(0));
            }
            var copyName = NextName(source.Name, names);

            long duplicateId;
            await using (var insert = new NpgsqlCommand(note ? NoteSql : ListSql, connection, transaction))
            {
                insert.Parameters.AddWithValue("id", id.Value);
                insert.Parameters.AddWithValue("board", source.BoardId);
                insert.Parameters.AddWithValue("name", copyName);
                duplicateId = (long)(await insert.ExecuteScalarAsync(cancellation))!;
            }
            if (!note)
            {
                var oldSeries = new List<Guid>();
                await using (var series = new NpgsqlCommand("""
                    SELECT DISTINCT repeat_series_id FROM tasks
                    WHERE list_id = @list AND repeat_series_id IS NOT NULL ORDER BY repeat_series_id
                    """, connection, transaction))
                {
                    series.Parameters.AddWithValue("list", id.Value);
                    await using var reader = await series.ExecuteReaderAsync(cancellation);
                    while (await reader.ReadAsync(cancellation)) oldSeries.Add(reader.GetGuid(0));
                }
                await using var tasks = new NpgsqlCommand(TasksSql, connection, transaction);
                tasks.Parameters.AddWithValue("source", id.Value);
                tasks.Parameters.AddWithValue("list", duplicateId);
                tasks.Parameters.AddWithValue("old_series", oldSeries.ToArray());
                tasks.Parameters.AddWithValue("new_series", oldSeries.Select(_ => Guid.NewGuid()).ToArray());
                await tasks.ExecuteNonQueryAsync(cancellation);
                await TaskHierarchyCopy.RemapParents(connection, transaction, id.Value, duplicateId, cancellation);
            }
            await transaction.CommitAsync(cancellation);
            return Results.Json(new { success = true, data = new { item_id = duplicateId, name = copyName } }, statusCode: 201);
        }
        catch (PostgresException exception) when (exception.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return Error(409, "Не удалось подобрать название копии. Попробуйте ещё раз.");
        }
        catch (Exception exception) when (exception is NpgsqlException or TimeoutException)
        {
            loggerFactory.CreateLogger(nameof(DuplicateCardEndpoint)).LogError(exception, "Workspace item duplication failed");
            return Error(503, "Не удалось дублировать элемент. Попробуйте позже.");
        }
    }

    private static string NextName(string sourceName, HashSet<string> names)
    {
        var match = NumberedCopy().Match(sourceName);
        var baseName = match.Success && names.Contains(match.Groups[1].Value) ? match.Groups[1].Value : sourceName;
        for (long number = 1; ; number++)
        {
            var suffix = $" ({number})";
            var candidate = string.Concat(baseName.EnumerateRunes().Take(80 - suffix.Length).Select(rune => rune.ToString())) + suffix;
            if (!names.Contains(candidate)) return candidate;
        }
    }

    private static IResult Error(int status, string message) =>
        Results.Json(new { success = false, error = message }, statusCode: status);

    [GeneratedRegex("^(.+) \\(([1-9][0-9]*)\\)$", RegexOptions.CultureInvariant)]
    private static partial Regex NumberedCopy();

    private const string ListSql = """
        INSERT INTO task_lists (user_id, board_id, flag_id, name, description, is_important,
            theme, created_at, is_pinned, sort_order, due_date)
        SELECT l.user_id, l.board_id, l.flag_id, @name, l.description, l.is_important,
            l.theme, l.created_at, l.is_pinned,
            COALESCE((SELECT max(position) FROM (
                SELECT sort_order AS position FROM task_lists WHERE board_id = @board
                UNION ALL SELECT sort_order::bigint FROM notes WHERE board_id = @board
            ) ordered), 0) + 1, l.due_date
        FROM task_lists l WHERE l.id = @id RETURNING id
        """;

    private const string NoteSql = """
        INSERT INTO notes (user_id, board_id, flag_id, title, body, annotation, is_important,
            theme, created_at, updated_at, is_pinned, sort_order, image_data, image_mime, image_offset)
        SELECT n.user_id, n.board_id, n.flag_id, @name, n.body, n.annotation, n.is_important,
            n.theme, n.created_at, n.updated_at, n.is_pinned,
            COALESCE((SELECT max(position) FROM (
                SELECT sort_order::bigint AS position FROM notes WHERE board_id = @board
                UNION ALL SELECT sort_order FROM task_lists WHERE board_id = @board
            ) ordered), 0) + 1, n.image_data, n.image_mime, n.image_offset
        FROM notes n WHERE n.id = @id RETURNING id
        """;

    private const string TasksSql = """
        WITH series_map AS (
            SELECT * FROM unnest(@old_series::uuid[], @new_series::uuid[]) AS ids(old_id, new_id)
        )
        INSERT INTO tasks (list_id, user_id, title, sort_order, is_completed, created_at, board_id,
            description, is_important, flag_id, due_date, location, scheduled_time, duration_minutes, is_urgent,
            deadline, urgency, repeat_interval, repeat_series_id, repeat_anchor_date, repeat_sequence)
        SELECT @list, t.user_id, t.title, t.sort_order, t.is_completed, t.created_at, t.board_id,
            t.description, t.is_important, t.flag_id, t.due_date, t.location, t.scheduled_time, t.duration_minutes, t.is_urgent,
            t.deadline, t.urgency, t.repeat_interval, series.new_id, t.repeat_anchor_date, t.repeat_sequence
        FROM tasks t LEFT JOIN series_map series ON series.old_id = t.repeat_series_id
        WHERE t.list_id = @source ORDER BY t.sort_order, t.id
        """;
}
