using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;
using Workspace.Api.Features.Workspaces.Tasks;
using NpgsqlTypes;

namespace Workspace.Api.Features.Workspaces.Boards;

internal static partial class CopyBoardEndpoint
{
    private sealed record SourceBoard(long OwnerId, string Name, long? SpaceId, long? OrganizationId);

    internal static async Task<IResult> Copy(HttpContext context, IConfiguration configuration,
        ILoggerFactory loggerFactory, JsonElement input)
    {
        var boardId = WorkspacePreviewEndpoint.Id(input, "board_id", 0);
        if (boardId is not > 0) return Error(422, "Выберите доску для копирования.");

        var connectionString = configuration.GetConnectionString("Workspace");
        if (string.IsNullOrWhiteSpace(connectionString)) return Error(503, "Сервис досок временно недоступен.");
        var cancellation = context.RequestAborted;
        var actor = WorkspaceActor.From(context);
        for (var attempt = 0; attempt < 3; attempt++)
        {
            try
            {
                await using var connection = new NpgsqlConnection(connectionString);
                await connection.OpenAsync(cancellation);
                await using var transaction = await connection.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, cancellation);
                if (!await actor.CheckWriteSession(transaction, cancellation)) return Error(401, "Требуется войти в аккаунт.");

                SourceBoard? source;
                await using (var read = new NpgsqlCommand(SourceSql, connection, transaction))
                {
                    read.Parameters.AddWithValue("board", boardId.Value);
                    read.Parameters.AddWithValue("actor", actor.Id);
                    await using var reader = await read.ExecuteReaderAsync(cancellation);
                    source = await reader.ReadAsync(cancellation)
                        ? new SourceBoard(reader.GetInt64(0), reader.GetString(1), reader.IsDBNull(2) ? null : reader.GetInt64(2),
                            reader.IsDBNull(3) ? null : reader.GetInt64(3)) : null;
                }
                if (source is null) return Error(404, "Доска не найдена или недоступна для копирования.");

                var names = new HashSet<string>(StringComparer.Ordinal);
                await using (var readNames = new NpgsqlCommand("""
                    SELECT name FROM boards WHERE user_id = @owner
                        AND personal_space_id IS NOT DISTINCT FROM @space
                        AND corporate_account_id IS NOT DISTINCT FROM @organization
                    """, connection, transaction))
                {
                    readNames.Parameters.AddWithValue("owner", source.OwnerId);
                    readNames.Parameters.Add("space", NpgsqlDbType.Bigint).Value = (object?)source.SpaceId ?? DBNull.Value;
                    readNames.Parameters.Add("organization", NpgsqlDbType.Bigint).Value = (object?)source.OrganizationId ?? DBNull.Value;
                    await using var reader = await readNames.ExecuteReaderAsync(cancellation);
                    while (await reader.ReadAsync(cancellation)) names.Add(reader.GetString(0));
                }
                var copyName = NextCopyName(source.Name, names);

                long newBoardId;
                await using (var insert = new NpgsqlCommand("""
                    INSERT INTO boards (user_id, name, description, board_type, corporate_account_id,
                        personal_space_id, lists_order_customized)
                    SELECT user_id, @name, description, board_type, corporate_account_id,
                        personal_space_id, lists_order_customized
                    FROM boards WHERE id = @source RETURNING id
                    """, connection, transaction))
                {
                    insert.Parameters.AddWithValue("name", copyName);
                    insert.Parameters.AddWithValue("source", boardId.Value);
                    newBoardId = (long)(await insert.ExecuteScalarAsync(cancellation))!;
                }

                var oldListIds = new List<long>();
                await using (var readLists = new NpgsqlCommand("SELECT id FROM task_lists WHERE board_id = @source ORDER BY id", connection, transaction))
                {
                    readLists.Parameters.AddWithValue("source", boardId.Value);
                    await using var reader = await readLists.ExecuteReaderAsync(cancellation);
                    while (await reader.ReadAsync(cancellation)) oldListIds.Add(reader.GetInt64(0));
                }
                var newListIds = new List<long>(oldListIds.Count);
                foreach (var oldId in oldListIds)
                {
                    await using var insert = new NpgsqlCommand("""
                        INSERT INTO task_lists (user_id, board_id, flag_id, name, description, is_important,
                            theme, created_at, is_pinned, sort_order, due_date)
                        SELECT user_id, @board, flag_id, name, description, is_important,
                            theme, created_at, is_pinned, sort_order, due_date
                        FROM task_lists WHERE id = @list RETURNING id
                        """, connection, transaction);
                    insert.Parameters.AddWithValue("board", newBoardId);
                    insert.Parameters.AddWithValue("list", oldId);
                    newListIds.Add((long)(await insert.ExecuteScalarAsync(cancellation))!);
                }

                var oldSeriesIds = new List<Guid>();
                await using (var readSeries = new NpgsqlCommand("""
                    SELECT DISTINCT repeat_series_id FROM tasks
                    WHERE board_id = @source AND repeat_series_id IS NOT NULL ORDER BY repeat_series_id
                    """, connection, transaction))
                {
                    readSeries.Parameters.AddWithValue("source", boardId.Value);
                    await using var reader = await readSeries.ExecuteReaderAsync(cancellation);
                    while (await reader.ReadAsync(cancellation)) oldSeriesIds.Add(reader.GetGuid(0));
                }
                var newSeriesIds = oldSeriesIds.Select(_ => Guid.NewGuid()).ToArray();
                await using (var insertTasks = new NpgsqlCommand(TasksSql, connection, transaction))
                {
                    insertTasks.Parameters.AddWithValue("source", boardId.Value);
                    insertTasks.Parameters.AddWithValue("board", newBoardId);
                    insertTasks.Parameters.AddWithValue("old_lists", oldListIds.ToArray());
                    insertTasks.Parameters.AddWithValue("new_lists", newListIds.ToArray());
                    insertTasks.Parameters.AddWithValue("old_series", oldSeriesIds.ToArray());
                    insertTasks.Parameters.AddWithValue("new_series", newSeriesIds);
                    await insertTasks.ExecuteNonQueryAsync(cancellation);
                }
                for (var index = 0; index < oldListIds.Count; index++)
                    await TaskHierarchyCopy.RemapParents(connection, transaction, oldListIds[index], newListIds[index], cancellation);
                await using (var insertNotes = new NpgsqlCommand(NotesSql, connection, transaction))
                {
                    insertNotes.Parameters.AddWithValue("source", boardId.Value);
                    insertNotes.Parameters.AddWithValue("board", newBoardId);
                    await insertNotes.ExecuteNonQueryAsync(cancellation);
                }

                await transaction.CommitAsync(cancellation);
                return Results.Json(new { success = true, data = new { board_id = newBoardId, name = copyName } }, statusCode: 201);
            }
            catch (PostgresException exception) when (attempt < 2 && exception.SqlState is
                PostgresErrorCodes.UniqueViolation or PostgresErrorCodes.SerializationFailure)
            {
                continue;
            }
            catch (PostgresException exception) when (exception.SqlState == PostgresErrorCodes.UniqueViolation)
            {
                return Error(409, "Не удалось подобрать название копии. Попробуйте ещё раз.");
            }
            catch (Exception exception) when (exception is NpgsqlException or TimeoutException)
            {
                loggerFactory.CreateLogger(nameof(CopyBoardEndpoint)).LogError(exception, "Board copy failed");
                return Error(503, "Не удалось скопировать доску. Попробуйте позже.");
            }
        }
        return Error(409, "Не удалось подобрать название копии. Попробуйте ещё раз.");
    }

    private static string NextCopyName(string sourceName, HashSet<string> names)
    {
        var match = CopySuffix().Match(sourceName);
        var baseName = match.Success && names.Contains(match.Groups[1].Value) ? match.Groups[1].Value : sourceName;
        for (long number = 1; ; number++)
        {
            var suffix = $" {number}";
            var candidate = string.Concat(baseName.EnumerateRunes().Take(60 - suffix.Length).Select(rune => rune.ToString())) + suffix;
            if (!names.Contains(candidate)) return candidate;
        }
    }

    private static IResult Error(int status, string message) =>
        Results.Json(new { success = false, error = message }, statusCode: status);

    [GeneratedRegex("^(.+) ([1-9][0-9]*)$", RegexOptions.CultureInvariant)]
    private static partial Regex CopySuffix();

    private const string SourceSql = """
        SELECT b.user_id, b.name, b.personal_space_id, b.corporate_account_id
        FROM active_workspace_boards b
        LEFT JOIN corporate_account_members m ON m.corporate_account_id = b.corporate_account_id
            AND m.user_id = @actor AND m.accepted_at IS NOT NULL AND m.role = 'owner'
        WHERE b.id = @board AND (
            b.corporate_account_id IS NULL AND b.user_id = @actor OR m.user_id IS NOT NULL
        ) AND NOT EXISTS (
            SELECT 1 FROM personal_spaces s WHERE s.user_id = b.user_id
                AND (s.id = b.personal_space_id OR b.personal_space_id IS NULL AND s.is_original)
                AND (s.delete_at IS NOT NULL OR s.archived_at IS NOT NULL OR s.purged_at IS NOT NULL)
        )
        FOR UPDATE OF b
        """;

    private const string TasksSql = """
        WITH list_map AS (
            SELECT * FROM unnest(@old_lists::bigint[], @new_lists::bigint[]) AS ids(old_id, new_id)
        ), series_map AS (
            SELECT * FROM unnest(@old_series::uuid[], @new_series::uuid[]) AS ids(old_id, new_id)
        )
        INSERT INTO tasks (list_id, user_id, title, sort_order, is_completed, created_at, board_id,
            description, is_important, flag_id, due_date, location, scheduled_time, duration_minutes, is_urgent,
            deadline, urgency, repeat_interval, repeat_series_id, repeat_anchor_date, repeat_sequence)
        SELECT lists.new_id, t.user_id, t.title, t.sort_order, t.is_completed, t.created_at, @board,
            t.description, t.is_important, t.flag_id, t.due_date, t.location, t.scheduled_time, t.duration_minutes, t.is_urgent,
            t.deadline, t.urgency, t.repeat_interval, series.new_id, t.repeat_anchor_date, t.repeat_sequence
        FROM tasks t JOIN list_map lists ON lists.old_id = t.list_id
        LEFT JOIN series_map series ON series.old_id = t.repeat_series_id
        WHERE t.board_id = @source ORDER BY t.list_id, t.sort_order, t.id
        """;

    private const string NotesSql = """
        INSERT INTO notes (user_id, board_id, flag_id, title, body, annotation, is_important,
            theme, created_at, updated_at, is_pinned, sort_order, image_data, image_mime, image_offset)
        SELECT user_id, @board, flag_id, title, body, annotation, is_important,
            theme, created_at, updated_at, is_pinned, sort_order, image_data, image_mime, image_offset
        FROM notes WHERE board_id = @source
        """;
}
