using Npgsql;

namespace Workspace.Api.Features.Workspaces.Spaces;

internal sealed class SpaceDeletionCleanup(IConfiguration configuration, ILogger<SpaceDeletionCleanup> logger)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var connectionString = configuration.GetConnectionString("Workspace");
        if (string.IsNullOrWhiteSpace(connectionString)) return;
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(15));
        do
        {
            try
            {
                await using var connection = new NpgsqlConnection(connectionString);
                await connection.OpenAsync(stoppingToken);
                await using var transaction = await connection.BeginTransactionAsync(stoppingToken);
                var expired = new List<(long Id, long UserId, bool Original)>();
                await using (var find = new NpgsqlCommand(ExpiredSql, connection, transaction))
                await using (var rows = await find.ExecuteReaderAsync(stoppingToken))
                {
                    while (await rows.ReadAsync(stoppingToken))
                        expired.Add((rows.GetInt64(0), rows.GetInt64(1), rows.GetBoolean(2)));
                }
                foreach (var space in expired)
                {
                    await using var command = new NpgsqlCommand(space.Original ? PurgeOriginalSql : PurgeSql, connection, transaction);
                    command.Parameters.AddWithValue("id", space.Id);
                    if (space.Original) command.Parameters.AddWithValue("user_id", space.UserId);
                    await command.ExecuteNonQueryAsync(stoppingToken);
                }
                await transaction.CommitAsync(stoppingToken);
            }
            catch (Exception error) when (error is NpgsqlException or TimeoutException)
            {
                logger.LogWarning(error, "Expired personal spaces could not be purged");
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private const string ExpiredSql = """
        SELECT id, user_id, is_original FROM personal_spaces
        WHERE delete_at <= clock_timestamp() AND purged_at IS NULL
        ORDER BY delete_at, id LIMIT 20 FOR UPDATE SKIP LOCKED
        """;

    // Keep parent and child deletes in order. Board cascades otherwise also touch the flags tied to their origin board.
    private const string PurgeSql = """
        DELETE FROM user_flags WHERE personal_space_id = @id;
        DELETE FROM boards WHERE personal_space_id = @id;
        DELETE FROM personal_spaces WHERE id = @id
        """;

    private const string PurgeOriginalSql = """
        DELETE FROM workspace_list_trash
            WHERE owner_id = @user_id AND corporate_account_id IS NULL AND personal_space_id IS NULL;
        DELETE FROM user_flags
            WHERE user_id = @user_id AND corporate_account_id IS NULL AND personal_space_id IS NULL;
        DELETE FROM boards
            WHERE user_id = @user_id AND corporate_account_id IS NULL AND personal_space_id IS NULL;
        UPDATE personal_spaces SET purged_at = clock_timestamp() WHERE id = @id
        """;
}
