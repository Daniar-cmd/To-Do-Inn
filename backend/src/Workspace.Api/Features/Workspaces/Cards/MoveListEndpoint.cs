using System.Text.Json;
using Npgsql;

namespace Workspace.Api.Features.Workspaces.Cards;

internal static class MoveListEndpoint
{
    internal static async Task<IResult> Move(HttpContext context, IConfiguration configuration, JsonElement input)
    {
        var listId = WorkspacePreviewEndpoint.Id(input, "list_id");
        var targetBoardId = WorkspacePreviewEndpoint.Id(input, "target_board_id");
        if (listId is not > 0 || targetBoardId is not > 0)
            return Results.Json(new { error = "Выберите доску для перемещения." }, statusCode: 422);
        var connectionString = configuration.GetConnectionString("Workspace");
        if (string.IsNullOrWhiteSpace(connectionString)) return Results.StatusCode(503);

        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync(context.RequestAborted);
        await using var transaction = await connection.BeginTransactionAsync(context.RequestAborted);
        if (!await WorkspaceActor.From(context).CheckWriteSession(transaction, context.RequestAborted))
            return Results.Unauthorized();
        await using (var defer = new NpgsqlCommand("SET CONSTRAINTS tasks_list_user_board_fkey DEFERRED", connection, transaction))
            await defer.ExecuteNonQueryAsync(context.RequestAborted);
        await using (var locked = new NpgsqlCommand("SELECT pg_advisory_xact_lock(@id)", connection, transaction))
        {
            locked.Parameters.AddWithValue("id", listId.Value);
            await locked.ExecuteNonQueryAsync(context.RequestAborted);
        }
        const string move = """
            UPDATE task_lists l SET board_id = target.id,
                sort_order = COALESCE((SELECT MIN(sort_order) FROM task_lists WHERE board_id = target.id), 0) - 1
            FROM active_workspace_boards source, active_workspace_boards target
            WHERE l.id = @list AND l.user_id = @user AND source.id = l.board_id
              AND source.user_id = @user AND target.id = @target AND target.user_id = @user
              AND source.corporate_account_id IS NULL AND target.corporate_account_id IS NULL
              AND source.personal_space_id IS NOT DISTINCT FROM target.personal_space_id
            RETURNING l.id
            """;
        await using (var command = new NpgsqlCommand(move, connection, transaction))
        {
            command.Parameters.AddWithValue("list", listId.Value);
            command.Parameters.AddWithValue("target", targetBoardId.Value);
            command.Parameters.AddWithValue("user", WorkspaceActor.From(context).Id);
            if (await command.ExecuteScalarAsync(context.RequestAborted) is null)
                return Results.Json(new { error = "Список или доска не найдены в этом пространстве." }, statusCode: 404);
        }
        await using (var tasks = new NpgsqlCommand("UPDATE tasks SET board_id = @board WHERE list_id = @list AND user_id = @user", connection, transaction))
        {
            tasks.Parameters.AddWithValue("board", targetBoardId.Value);
            tasks.Parameters.AddWithValue("list", listId.Value);
            tasks.Parameters.AddWithValue("user", WorkspaceActor.From(context).Id);
            await tasks.ExecuteNonQueryAsync(context.RequestAborted);
        }
        await transaction.CommitAsync(context.RequestAborted);
        return Results.Ok(new { success = true, data = new { moved = true } });
    }
}
