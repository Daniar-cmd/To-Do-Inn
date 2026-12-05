using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace Workspace.Api.Features.Workspaces.Boards;

internal static class MoveBoardEndpoint
{
    internal static async Task<IResult> Move(HttpContext context, IConfiguration configuration,
        ILoggerFactory loggerFactory, JsonElement input)
    {
        var boardId = WorkspacePreviewEndpoint.Id(input, "board_id", 0);
        var targetSpaceId = WorkspacePreviewEndpoint.Id(input, "target_space_id", 0);
        if (boardId is not > 0 || targetSpaceId is 0
            || !input.TryGetProperty("target_space_id", out _))
            return Error(422, "Выберите пространство для перемещения.");

        var connectionString = configuration.GetConnectionString("Workspace");
        if (string.IsNullOrWhiteSpace(connectionString)) return Error(503, "Сервис досок временно недоступен.");
        var cancellation = context.RequestAborted;
        var userId = WorkspaceActor.From(context).Id;
        try
        {
            await using var connection = new NpgsqlConnection(connectionString);
            await connection.OpenAsync(cancellation);
            await using var transaction = await connection.BeginTransactionAsync(cancellation);
            if (!await WorkspaceActor.From(context).CheckWriteSession(transaction, cancellation))
                return Error(401, "Требуется войти в аккаунт.");

            long? sourceSpaceId;
            await using (var source = new NpgsqlCommand("""
                SELECT personal_space_id FROM boards
                WHERE id = @board AND user_id = @user AND corporate_account_id IS NULL
                FOR UPDATE
                """, connection, transaction))
            {
                source.Parameters.AddWithValue("board", boardId.Value);
                source.Parameters.AddWithValue("user", userId);
                await using var reader = await source.ExecuteReaderAsync(cancellation);
                if (!await reader.ReadAsync(cancellation)) return Error(404, "Личная доска не найдена.");
                sourceSpaceId = reader.IsDBNull(0) ? null : reader.GetInt64(0);
            }
            if (sourceSpaceId == targetSpaceId) return Error(422, "Доска уже находится в этом пространстве.");

            // Older accounts can use the implicit original space without a personal_spaces row.
            var sourceActive = sourceSpaceId is null;
            var targetActive = targetSpaceId is null;
            await using (var spaces = new NpgsqlCommand("""
                SELECT id, is_original, delete_at IS NULL AND archived_at IS NULL AND purged_at IS NULL AS active
                FROM personal_spaces WHERE user_id = @user
                    AND (id = @source OR id = @target OR is_original AND (@source IS NULL OR @target IS NULL))
                ORDER BY id FOR UPDATE
                """, connection, transaction))
            {
                spaces.Parameters.AddWithValue("user", userId);
                spaces.Parameters.Add("source", NpgsqlDbType.Bigint).Value = (object?)sourceSpaceId ?? DBNull.Value;
                spaces.Parameters.Add("target", NpgsqlDbType.Bigint).Value = (object?)targetSpaceId ?? DBNull.Value;
                await using var reader = await spaces.ExecuteReaderAsync(cancellation);
                while (await reader.ReadAsync(cancellation))
                {
                    var id = reader.GetInt64(0);
                    var original = reader.GetBoolean(1);
                    var active = reader.GetBoolean(2);
                    if (sourceSpaceId == id || sourceSpaceId is null && original)
                        sourceActive = active && (sourceSpaceId is null || !original);
                    if (targetSpaceId == id || targetSpaceId is null && original)
                        targetActive = active && (targetSpaceId is null || !original);
                }
            }
            if (!sourceActive || !targetActive)
                return Error(409, "Пространство недоступно для перемещения. Сначала восстановите его.");

            await using (var other = new NpgsqlCommand("""
                SELECT EXISTS (SELECT 1 FROM boards WHERE user_id = @user AND id <> @board
                    AND corporate_account_id IS NULL AND personal_space_id IS NOT DISTINCT FROM @source)
                """, connection, transaction))
            {
                other.Parameters.AddWithValue("user", userId);
                other.Parameters.AddWithValue("board", boardId.Value);
                other.Parameters.Add("source", NpgsqlDbType.Bigint).Value = (object?)sourceSpaceId ?? DBNull.Value;
                if (await other.ExecuteScalarAsync(cancellation) is not true)
                    return Error(409, "Нельзя переместить последнюю доску пространства.");
            }

            var flags = new List<(long Id, string Name, string Color)>();
            await using (var used = new NpgsqlCommand("""
                SELECT DISTINCT f.id, f.name, f.color FROM user_flags f
                WHERE f.user_id = @user AND f.id IN (
                    SELECT flag_id FROM task_lists WHERE board_id = @board AND flag_id IS NOT NULL
                    UNION SELECT flag_id FROM tasks WHERE board_id = @board AND flag_id IS NOT NULL
                    UNION SELECT flag_id FROM notes WHERE board_id = @board AND flag_id IS NOT NULL)
                ORDER BY f.id
                """, connection, transaction))
            {
                used.Parameters.AddWithValue("user", userId);
                used.Parameters.AddWithValue("board", boardId.Value);
                await using var reader = await used.ExecuteReaderAsync(cancellation);
                while (await reader.ReadAsync(cancellation))
                    flags.Add((reader.GetInt64(0), reader.GetString(1), reader.GetString(2)));
            }

            await using (var origin = new NpgsqlCommand("""
                UPDATE user_flags SET board_id = NULL WHERE board_id = @board AND user_id = @user
                    AND personal_space_id IS NOT DISTINCT FROM @source
                """, connection, transaction))
            {
                origin.Parameters.AddWithValue("board", boardId.Value);
                origin.Parameters.AddWithValue("user", userId);
                origin.Parameters.Add("source", NpgsqlDbType.Bigint).Value = (object?)sourceSpaceId ?? DBNull.Value;
                await origin.ExecuteNonQueryAsync(cancellation);
            }
            await using (var board = new NpgsqlCommand("UPDATE boards SET personal_space_id = @target WHERE id = @board", connection, transaction))
            {
                board.Parameters.AddWithValue("board", boardId.Value);
                board.Parameters.Add("target", NpgsqlDbType.Bigint).Value = (object?)targetSpaceId ?? DBNull.Value;
                await board.ExecuteNonQueryAsync(cancellation);
            }
            foreach (var flag in flags)
            {
                long newId;
                await using (var existing = new NpgsqlCommand("""
                    SELECT id FROM user_flags WHERE user_id = @user AND corporate_account_id IS NULL
                        AND personal_space_id IS NOT DISTINCT FROM @target AND name = @name AND color = @color
                    ORDER BY id LIMIT 1 FOR KEY SHARE
                    """, connection, transaction))
                {
                    existing.Parameters.AddWithValue("user", userId);
                    existing.Parameters.Add("target", NpgsqlDbType.Bigint).Value = (object?)targetSpaceId ?? DBNull.Value;
                    existing.Parameters.AddWithValue("name", flag.Name);
                    existing.Parameters.AddWithValue("color", flag.Color);
                    newId = await existing.ExecuteScalarAsync(cancellation) is long id ? id : 0;
                }
                if (newId == 0)
                {
                    await using var clone = new NpgsqlCommand("""
                        INSERT INTO user_flags (user_id, board_id, personal_space_id, name, color)
                        VALUES (@user, NULL, @target, @name, @color) RETURNING id
                        """, connection, transaction);
                    clone.Parameters.AddWithValue("user", userId);
                    clone.Parameters.Add("target", NpgsqlDbType.Bigint).Value = (object?)targetSpaceId ?? DBNull.Value;
                    clone.Parameters.AddWithValue("name", flag.Name);
                    clone.Parameters.AddWithValue("color", flag.Color);
                    newId = (long)(await clone.ExecuteScalarAsync(cancellation))!;
                }
                foreach (var table in new[] { "task_lists", "tasks", "notes" })
                {
                    await using var remap = new NpgsqlCommand($"UPDATE {table} SET flag_id = @new WHERE board_id = @board AND flag_id = @old", connection, transaction);
                    remap.Parameters.AddWithValue("new", newId);
                    remap.Parameters.AddWithValue("old", flag.Id);
                    remap.Parameters.AddWithValue("board", boardId.Value);
                    await remap.ExecuteNonQueryAsync(cancellation);
                }
            }
            await using (var trash = new NpgsqlCommand("""
                UPDATE workspace_list_trash SET personal_space_id = @target
                WHERE board_id = @board AND owner_id = @user AND corporate_account_id IS NULL
                """, connection, transaction))
            {
                trash.Parameters.AddWithValue("board", boardId.Value);
                trash.Parameters.AddWithValue("user", userId);
                trash.Parameters.Add("target", NpgsqlDbType.Bigint).Value = (object?)targetSpaceId ?? DBNull.Value;
                await trash.ExecuteNonQueryAsync(cancellation);
            }
            await transaction.CommitAsync(cancellation);
            return Results.Ok(new { success = true, data = new { board_id = boardId.Value } });
        }
        catch (PostgresException exception) when (exception.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return Error(409, "В целевом пространстве уже есть доска с таким названием.");
        }
        catch (Exception exception) when (exception is NpgsqlException or TimeoutException)
        {
            loggerFactory.CreateLogger(nameof(MoveBoardEndpoint)).LogError(exception, "Board move failed");
            return Error(503, "Не удалось переместить доску. Попробуйте позже.");
        }
    }

    private static IResult Error(int status, string message) =>
        Results.Json(new { success = false, error = message }, statusCode: status);
}
