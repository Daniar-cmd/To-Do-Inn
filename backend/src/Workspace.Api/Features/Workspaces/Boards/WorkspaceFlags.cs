using Npgsql;

namespace Workspace.Api.Features.Workspaces.Boards;

internal static class WorkspaceFlags
{
    internal sealed record Flag(long Id, string Name, string Color);

    internal static async Task<Flag?> ResolveFlag(NpgsqlTransaction transaction, long boardId, long? flagId,
        string newFlag, CancellationToken cancellation)
    {
        if (flagId is null && newFlag.Length == 0) return null;
        const string insert = """
            INSERT INTO user_flags (board_id, user_id, corporate_account_id, personal_space_id, name)
            SELECT id, user_id, corporate_account_id, personal_space_id, @name FROM active_workspace_boards WHERE id = @board
            RETURNING id, name, color
            """;
        const string select = """
            SELECT f.id, f.name, f.color FROM user_flags f
            JOIN workspace_board_flags scope ON scope.id = f.id
            WHERE f.id = @flag AND scope.board_id = @board FOR KEY SHARE OF f
            """;
        await using var command = new NpgsqlCommand(flagId is null ? insert : select, transaction.Connection!, transaction);
        command.Parameters.AddWithValue("board", boardId);
        if (flagId is long selected)
            command.Parameters.AddWithValue("flag", selected);
        else
            command.Parameters.AddWithValue("name", newFlag);
        await using var reader = await command.ExecuteReaderAsync(cancellation);
        return await reader.ReadAsync(cancellation) ? new Flag(reader.GetInt64(0), reader.GetString(1), reader.GetString(2)) : null;
    }
}
