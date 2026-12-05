using System.Text.Json;
using Npgsql;

namespace Workspace.Api.Features.Workspaces.Notes;

internal static class NoteActionsEndpoint
{
    internal static async Task<IResult> Change(HttpContext context, IConfiguration configuration, JsonElement input, bool move)
    {
        var noteId = WorkspacePreviewEndpoint.Id(input, "note_id");
        var targetBoardId = move ? WorkspacePreviewEndpoint.Id(input, "target_board_id") : null;
        if (noteId is not > 0 || move && targetBoardId is not > 0)
            return Results.Json(new { success = false, error = "Выберите заметку и доску." }, statusCode: 422);
        var connectionString = configuration.GetConnectionString("Workspace");
        if (string.IsNullOrWhiteSpace(connectionString)) return Results.StatusCode(503);

        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync(context.RequestAborted);
        await using var transaction = await connection.BeginTransactionAsync(context.RequestAborted);
        if (!await WorkspaceActor.From(context).CheckWriteSession(transaction, context.RequestAborted))
            return Results.Unauthorized();
        const string moveSql = """
            UPDATE notes n SET board_id = target.id,
                sort_order = COALESCE((SELECT MIN(sort_order) FROM notes WHERE board_id = target.id), 0) - 1
            FROM active_workspace_boards source, active_workspace_boards target
            WHERE n.id = @note AND n.user_id = @user AND source.id = n.board_id
              AND source.user_id = @user AND target.id = @target AND target.user_id = @user
              AND source.corporate_account_id IS NULL AND target.corporate_account_id IS NULL
              AND source.personal_space_id IS NOT DISTINCT FROM target.personal_space_id
            RETURNING n.id
            """;
        const string deleteSql = """
            DELETE FROM notes n USING active_workspace_boards b
            WHERE n.id = @note AND b.id = n.board_id AND b.user_id = n.user_id
              AND ((b.corporate_account_id IS NULL AND b.user_id = @user)
                OR EXISTS (SELECT 1 FROM corporate_account_members m
                           WHERE m.corporate_account_id = b.corporate_account_id
                             AND m.user_id = @user AND m.accepted_at IS NOT NULL))
            RETURNING n.id
            """;
        await using var command = new NpgsqlCommand(move ? moveSql : deleteSql, connection, transaction);
        command.Parameters.AddWithValue("note", noteId.Value);
        command.Parameters.AddWithValue("user", WorkspaceActor.From(context).Id);
        if (move) command.Parameters.AddWithValue("target", targetBoardId!.Value);
        if (await command.ExecuteScalarAsync(context.RequestAborted) is null)
            return Results.Json(new { success = false, error = "Заметка или доска не найдены в этом пространстве." }, statusCode: 404);
        await transaction.CommitAsync(context.RequestAborted);
        return Results.Ok(new { success = true, data = new { changed = true } });
    }
}
