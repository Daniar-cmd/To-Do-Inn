using System.Data;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace Workspace.Api.Features.Workspaces;

internal static class DeleteWorkspaceEndpoint
{
    private sealed record DeleteInput(long Id, bool Board);

    public static async Task<IResult> Delete(HttpContext context, IConfiguration configuration, ILoggerFactory loggerFactory)
    {
        var cancellation = context.RequestAborted;
        DeleteInput? input;
        try
        {
            input = await context.Request.ReadFromJsonAsync<DeleteInput>(cancellation);
        }
        catch (JsonException)
        {
            return Error(400, "Invalid JSON request");
        }
        if (input is null) return Error(400, "Invalid JSON request");
        return await DeleteFromQuery(context, configuration, loggerFactory, input.Board, input.Id);
    }

    internal static Task<IResult> DeleteFromQuery(HttpContext context, IConfiguration configuration,
        ILoggerFactory loggerFactory, bool board, long id) =>
        id <= 0 ? Task.FromResult(Error(422, board ? "Некорректная доска." : "Некорректный список."))
            : Write(context, configuration, loggerFactory, (transaction, userId, cancellation) =>
                board ? DeleteBoard(transaction, id, userId, cancellation) : DeleteList(transaction, id, userId, cancellation));

    internal static Task<IResult> ClearTrash(HttpContext context, IConfiguration configuration,
        ILoggerFactory loggerFactory, JsonElement input) =>
        WorkspacePreviewEndpoint.Id(input, "board_id") is long boardId
            ? Write(context, configuration, loggerFactory, (transaction, userId, cancellation) =>
                ClearListTrash(transaction, boardId, userId, cancellation))
            : Task.FromResult(Error(422, "Некорректная доска."));

    private static async Task<IResult> Write(HttpContext context, IConfiguration configuration, ILoggerFactory loggerFactory,
        Func<NpgsqlTransaction, long, CancellationToken, Task<IResult>> action)
    {
        var cancellation = context.RequestAborted;
        var connectionString = configuration.GetConnectionString("Workspace");
        if (string.IsNullOrWhiteSpace(connectionString))
            return Error(503, "Рабочее пространство временно недоступно.");

        try
        {
            await using var connection = new NpgsqlConnection(connectionString);
            await connection.OpenAsync(cancellation);
            await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellation);
            var actor = WorkspaceActor.From(context);
            if (!await actor.CheckWriteSession(transaction, cancellation))
                return Error(401, "Требуется войти в аккаунт.");
            return await action(transaction, actor.Id, cancellation);
        }
        catch (PostgresException exception) when (exception.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return Error(409, "Это название уже используется. Выберите другое.");
        }
        catch (Exception exception) when (exception is NpgsqlException or TimeoutException)
        {
            loggerFactory.CreateLogger(nameof(DeleteWorkspaceEndpoint)).LogError(exception, "Workspace deletion failed");
            return Error(503, "Рабочее пространство временно недоступно.");
        }
    }

    private static async Task<IResult> DeleteBoard(NpgsqlTransaction transaction, long boardId, long userId,
        CancellationToken cancellation)
    {
        long? organizationId;
        long? personalSpaceId;
        bool isDefault;
        await using (var find = Command(transaction, FindBoardSql, ("id", boardId), ("user_id", userId)))
        await using (var row = await find.ExecuteReaderAsync(cancellation))
        {
            if (!await row.ReadAsync(cancellation)) return Error(404, "Доска не найдена.");
            organizationId = row.IsDBNull(0) ? null : row.GetInt64(0);
            personalSpaceId = row.IsDBNull(3) ? null : row.GetInt64(3);
            isDefault = row.GetBoolean(1);
            if (organizationId is not null && (row.IsDBNull(2) || row.GetString(2) != "owner"))
                return Error(403, "Только owner может управлять досками организации и приглашать участников.");
        }

        await using var replacementQuery = Command(transaction, ReplacementSql, ("id", boardId), ("user_id", userId));
        replacementQuery.Parameters.Add("organization", NpgsqlDbType.Bigint).Value = (object?)organizationId ?? DBNull.Value;
        replacementQuery.Parameters.Add("space", NpgsqlDbType.Bigint).Value = (object?)personalSpaceId ?? DBNull.Value;
        if (await replacementQuery.ExecuteScalarAsync(cancellation) is not long replacement)
            return Error(409, "Нельзя удалить последнюю доску.");

        await using (var delete = Command(transaction, "DELETE FROM boards WHERE id = @id", ("id", boardId)))
            await delete.ExecuteNonQueryAsync(cancellation);
        if (isDefault)
        {
            await using var promote = Command(transaction, "UPDATE boards SET is_default = true WHERE id = @id", ("id", replacement));
            await promote.ExecuteNonQueryAsync(cancellation);
        }

        await transaction.CommitAsync(cancellation);
        return Results.Json(new { success = true, data = new { deleted = true, replacement_board_id = replacement } });
    }

    private static async Task<IResult> DeleteList(NpgsqlTransaction transaction, long listId, long userId,
        CancellationToken cancellation)
    {
        // Share the ordering lock used by task creation, moves and repeat generation.
        await using (var listLock = Command(transaction, "SELECT pg_advisory_xact_lock(@id)", ("id", listId)))
            await listLock.ExecuteNonQueryAsync(cancellation);

        await using (var find = Command(transaction, FindListSql, ("id", listId), ("user_id", userId)))
        await using (var row = await find.ExecuteReaderAsync(cancellation))
        {
            if (!await row.ReadAsync(cancellation)) return Error(404, "Список не найден.");
        }

        await using (var archive = Command(transaction, ListTrash.ArchiveSql, ("id", listId), ("user_id", userId)))
            if (await archive.ExecuteNonQueryAsync(cancellation) != 1) return Error(404, "Список не найден.");

        await using (var delete = Command(transaction, "DELETE FROM task_lists WHERE id = @id", ("id", listId)))
            await delete.ExecuteNonQueryAsync(cancellation);

        await transaction.CommitAsync(cancellation);
        return Results.Json(new { success = true, data = new { deleted = true } });
    }

    private static async Task<IResult> ClearListTrash(NpgsqlTransaction transaction, long boardId, long userId,
        CancellationToken cancellation)
    {
        long? organizationId;
        long? personalSpaceId;
        await using (var find = Command(transaction, FindBoardSql, ("id", boardId), ("user_id", userId)))
        await using (var row = await find.ExecuteReaderAsync(cancellation))
        {
            if (!await row.ReadAsync(cancellation)) return Error(404, "Доска не найдена.");
            organizationId = row.IsDBNull(0) ? null : row.GetInt64(0);
            personalSpaceId = row.IsDBNull(3) ? null : row.GetInt64(3);
        }

        await using var clear = Command(transaction, ListTrash.ClearSql, ("user_id", userId));
        clear.Parameters.Add("organization", NpgsqlDbType.Bigint).Value = (object?)organizationId ?? DBNull.Value;
        clear.Parameters.Add("space", NpgsqlDbType.Bigint).Value = (object?)personalSpaceId ?? DBNull.Value;
        var count = await clear.ExecuteNonQueryAsync(cancellation);
        await transaction.CommitAsync(cancellation);
        return Results.Json(new { success = true, data = new { cleared = count } });
    }

    private static NpgsqlCommand Command(NpgsqlTransaction transaction, string sql, params (string Name, long Value)[] args)
    {
        var command = new NpgsqlCommand(sql, transaction.Connection!, transaction);
        foreach (var (name, value) in args) command.Parameters.AddWithValue(name, value);
        return command;
    }

    private static IResult Error(int status, string error) =>
        Results.Json(new { success = false, error }, statusCode: status);

    private const string FindBoardSql = """
        SELECT b.corporate_account_id, b.is_default, m.role, b.personal_space_id
        FROM active_workspace_boards b
        LEFT JOIN corporate_account_members m ON m.corporate_account_id = b.corporate_account_id
            AND m.user_id = @user_id AND m.accepted_at IS NOT NULL
        WHERE b.id = @id AND (
            (b.corporate_account_id IS NULL AND b.user_id = @user_id) OR m.user_id IS NOT NULL
        )
        FOR UPDATE OF b
        """;

    private const string ReplacementSql = """
        SELECT id FROM active_workspace_boards
        WHERE id <> @id AND (
            corporate_account_id = @organization OR
            (CAST(@organization AS bigint) IS NULL AND corporate_account_id IS NULL AND user_id = @user_id
             AND personal_space_id IS NOT DISTINCT FROM @space)
        )
        ORDER BY is_default DESC, created_at, id
        LIMIT 1 FOR UPDATE
        """;

    private const string FindListSql = """
        SELECT l.id
        FROM task_lists l
        JOIN active_workspace_boards b ON b.id = l.board_id AND b.user_id = l.user_id
        WHERE l.id = @id AND (
            (b.corporate_account_id IS NULL AND b.user_id = @user_id)
            OR EXISTS (
                SELECT 1 FROM corporate_account_members m
                WHERE m.corporate_account_id = b.corporate_account_id
                  AND m.user_id = @user_id AND m.accepted_at IS NOT NULL
            )
        )
        FOR UPDATE OF l
        """;
}
