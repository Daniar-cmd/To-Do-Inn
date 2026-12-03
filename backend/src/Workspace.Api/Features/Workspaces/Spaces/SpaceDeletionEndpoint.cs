using System.Text.Json;
using Npgsql;
using Workspace.Api.Features.Accounts.Auth.Credentials;

namespace Workspace.Api.Features.Workspaces.Spaces;

internal static class SpaceDeletionEndpoint
{
    internal static async Task<IResult> Change(HttpContext context, IConfiguration configuration,
        ILoggerFactory loggerFactory, JsonElement input, bool undo)
    {
        var requested = WorkspacePreviewEndpoint.Id(input, "space_id", 0);
        if (requested is 0 || undo && requested is null) return Error(422, "Некорректное пространство.");
        var mode = undo ? null : WorkspacePreviewEndpoint.Text(input, "mode");
        var password = undo ? null : WorkspacePreviewEndpoint.Text(input, "password");
        if (!undo && (mode is not ("delayed" or "immediate") || string.IsNullOrEmpty(password) || password.Length > 128))
            return Error(422, "Выберите способ удаления и введите пароль.");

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

            if (!undo)
            {
                await using var verify = new NpgsqlCommand("SELECT password_hash FROM users WHERE id = @user_id", connection, transaction);
                verify.Parameters.AddWithValue("user_id", actor.Id);
                var hash = await verify.ExecuteScalarAsync(cancellation) as string;
                if (!LegacyPasswordVerifier.Verify(password!, hash)) return Error(403, "Текущий пароль указан неверно.");
            }

            var spaceId = await PersonalSpaceTarget.Resolve(transaction, actor.Id, requested, cancellation);
            if (spaceId is null) return Error(404, "Пространство не найдено.");
            await using var command = new NpgsqlCommand(undo ? UndoSql : ScheduleSql, connection, transaction);
            command.Parameters.AddWithValue("space_id", spaceId.Value);
            command.Parameters.AddWithValue("user_id", actor.Id);
            if (!undo) command.Parameters.AddWithValue("mode", mode!);
            var result = await command.ExecuteScalarAsync(cancellation) as string;
            if (result is null) return Error(404, "Пространство не найдено или срок отмены истёк.");
            if (result == "last") return Error(409, "Нельзя удалить единственное личное пространство.");
            if (result == "scheduled") return Error(409, "Удаление этого пространства уже запланировано.");
            if (result == "archived") return Error(409, "Сначала восстановите пространство из архива.");

            await transaction.CommitAsync(cancellation);
            return Results.Text(result, "application/json");
        }
        catch (Exception exception) when (exception is NpgsqlException or TimeoutException)
        {
            loggerFactory.CreateLogger(nameof(SpaceDeletionEndpoint)).LogError(exception, "Personal space deletion change failed");
            return Error(503, "Пространства временно недоступны.");
        }
    }

    private static IResult Error(int status, string message) =>
        Results.Json(new { success = false, error = message }, statusCode: status);

    private const string ScheduleSql = """
        WITH target AS (
            SELECT s.* FROM personal_spaces s WHERE s.id = @space_id AND s.user_id = @user_id
        ), alternatives AS (
            SELECT b.id
            FROM active_workspace_boards b CROSS JOIN target t
            WHERE b.user_id = @user_id AND b.corporate_account_id IS NULL
                AND NOT (b.personal_space_id IS NOT DISTINCT FROM CASE WHEN t.is_original THEN NULL ELSE t.id END)
                AND NOT EXISTS (
                    SELECT 1 FROM personal_spaces s WHERE s.user_id = b.user_id AND (s.delete_at IS NOT NULL OR s.archived_at IS NOT NULL)
                        AND (s.id = b.personal_space_id OR s.is_original AND b.personal_space_id IS NULL)
                )
            ORDER BY b.is_default DESC, b.id
            LIMIT 1
        ), scheduled AS (
            UPDATE personal_spaces s SET delete_mode = @mode, delete_at = clock_timestamp() + CASE WHEN @mode = 'delayed' THEN interval '24 hours' ELSE interval '30 seconds' END
            FROM alternatives a WHERE s.id = @space_id AND s.user_id = @user_id AND s.delete_at IS NULL AND s.archived_at IS NULL
            RETURNING s.id, s.name, s.delete_at, a.id AS replacement_board_id
        )
        SELECT CASE WHEN t.archived_at IS NOT NULL THEN 'archived'
            WHEN t.delete_at IS NOT NULL THEN 'scheduled'
            WHEN NOT EXISTS (SELECT 1 FROM alternatives) THEN 'last'
            ELSE (SELECT jsonb_build_object('success', true, 'data', jsonb_build_object(
                'id', id, 'name', name, 'delete_at', delete_at, 'replacement_board_id', replacement_board_id
            ))::text FROM scheduled) END
        FROM target t
        """;

    private const string UndoSql = """
        WITH restored AS (
            UPDATE personal_spaces SET delete_at = NULL, delete_mode = NULL
            WHERE id = @space_id AND user_id = @user_id AND purged_at IS NULL AND delete_at > clock_timestamp()
            RETURNING id
        )
        SELECT jsonb_build_object('success', true, 'data', jsonb_build_object('id', id))::text FROM restored
        """;
}
