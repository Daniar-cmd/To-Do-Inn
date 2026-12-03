using Npgsql;

namespace Workspace.Api.Features.Workspaces.Spaces;

internal static class PersonalSpaceTarget
{
    internal static async Task<long?> Resolve(NpgsqlTransaction transaction, long userId, long? spaceId, CancellationToken cancellation)
    {
        if (spaceId is not null) return spaceId;
        await using var command = new NpgsqlCommand(OriginalSql, transaction.Connection, transaction);
        command.Parameters.AddWithValue("user_id", userId);
        return (long?)await command.ExecuteScalarAsync(cancellation);
    }

    private const string OriginalSql = """
        INSERT INTO personal_spaces (user_id, name, description, icon, accent, is_original, created_at)
        SELECT @user_id, 'Личное пространство', '', 'user', NULL, true,
            (SELECT min(created_at) FROM boards WHERE user_id = @user_id AND corporate_account_id IS NULL AND personal_space_id IS NULL)
        WHERE EXISTS (
            SELECT 1 FROM boards WHERE user_id = @user_id AND corporate_account_id IS NULL AND personal_space_id IS NULL
        )
        ON CONFLICT (user_id) WHERE is_original DO UPDATE SET user_id = EXCLUDED.user_id
        RETURNING id
        """;
}
