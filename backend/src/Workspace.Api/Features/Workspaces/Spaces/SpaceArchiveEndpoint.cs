using System.Text.Json;
using Npgsql;

namespace Workspace.Api.Features.Workspaces.Spaces;

internal static class SpaceArchiveEndpoint
{
    internal static async Task<IResult> Change(HttpContext context, IConfiguration configuration,
        ILoggerFactory loggerFactory, JsonElement input, bool restore)
    {
        var requested = WorkspacePreviewEndpoint.Id(input, "space_id", 0);
        if (requested is 0 || restore && requested is null) return Error(422, "Некорректное пространство.");
        var reason = restore ? "" : WorkspacePreviewEndpoint.Text(input, "reason")?.Trim() ?? "";
        if (reason.Length > 240) return Error(422, "Причина не должна превышать 240 символов.");

        var connectionString = configuration.GetConnectionString("Workspace");
        if (string.IsNullOrWhiteSpace(connectionString)) return Error(503, "Пространства временно недоступны.");
        var actor = WorkspaceActor.From(context);
        var cancellation = context.RequestAborted;
        try
        {
            await using var connection = new NpgsqlConnection(connectionString);
            await connection.OpenAsync(cancellation);
            await using var transaction = await connection.BeginTransactionAsync(cancellation);
            if (!await actor.CheckWriteSession(transaction, cancellation)) return Error(401, "Требуется войти в аккаунт.");
            var spaceId = await PersonalSpaceTarget.Resolve(transaction, actor.Id, requested, cancellation);
            if (spaceId is null) return Error(404, "Пространство не найдено.");
            await using var command = new NpgsqlCommand(restore ? RestoreSql : ArchiveSql, connection, transaction);
            command.Parameters.AddWithValue("space_id", spaceId.Value);
            command.Parameters.AddWithValue("user_id", actor.Id);
            if (!restore) command.Parameters.AddWithValue("reason", reason);
            var result = await command.ExecuteScalarAsync(cancellation) as string;
            if (result is null) return Error(404, "Пространство не найдено.");
            if (result == "last") return Error(409, "Нельзя архивировать единственное активное личное пространство.");
            if (result == "unavailable") return Error(409, "Сначала восстановите пространство или отмените удаление.");
            await transaction.CommitAsync(cancellation);
            return Results.Text(result, "application/json");
        }
        catch (Exception exception) when (exception is NpgsqlException or TimeoutException)
        {
            loggerFactory.CreateLogger(nameof(SpaceArchiveEndpoint)).LogError(exception, "Personal space archive change failed");
            return Error(503, "Пространства временно недоступны.");
        }
    }

    private static IResult Error(int status, string message) =>
        Results.Json(new { success = false, error = message }, statusCode: status);

    private const string ArchiveSql = """
        WITH target AS (
            SELECT s.* FROM personal_spaces s WHERE s.id = @space_id AND s.user_id = @user_id FOR UPDATE
        ), alternatives AS (
            SELECT b.id FROM active_workspace_boards b CROSS JOIN target t
            WHERE b.user_id = @user_id AND b.corporate_account_id IS NULL
                AND NOT (b.personal_space_id IS NOT DISTINCT FROM CASE WHEN t.is_original THEN NULL ELSE t.id END)
                AND NOT EXISTS (
                    SELECT 1 FROM personal_spaces s WHERE s.user_id = b.user_id
                        AND (s.archived_at IS NOT NULL OR s.delete_at IS NOT NULL)
                        AND (s.id = b.personal_space_id OR s.is_original AND b.personal_space_id IS NULL)
                )
            ORDER BY b.is_default DESC, b.id LIMIT 1
        ), archived AS (
            UPDATE personal_spaces s SET archived_at = clock_timestamp(), archive_reason = @reason
            FROM alternatives a WHERE s.id = @space_id AND s.user_id = @user_id
                AND s.archived_at IS NULL AND s.delete_at IS NULL
            RETURNING s.id, s.archived_at, a.id AS replacement_board_id
        )
        SELECT CASE WHEN t.archived_at IS NOT NULL OR t.delete_at IS NOT NULL THEN 'unavailable'
            WHEN NOT EXISTS (SELECT 1 FROM alternatives) THEN 'last'
            ELSE (SELECT jsonb_build_object('success', true, 'data', jsonb_build_object(
                'id', id, 'archived_at', archived_at, 'replacement_board_id', replacement_board_id
            ))::text FROM archived) END
        FROM target t
        """;

    private const string RestoreSql = """
        WITH restored AS (
            UPDATE personal_spaces SET archived_at = NULL, archive_reason = ''
            WHERE id = @space_id AND user_id = @user_id AND archived_at IS NOT NULL AND delete_at IS NULL
            RETURNING id
        )
        SELECT jsonb_build_object('success', true, 'data', jsonb_build_object('id', id))::text FROM restored
        """;
}
