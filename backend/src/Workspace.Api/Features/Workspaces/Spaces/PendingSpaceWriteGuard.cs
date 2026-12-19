using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace Workspace.Api.Features.Workspaces.Spaces;

internal static class PendingSpaceWriteGuard
{
    internal static async Task<IResult?> RejectAsync(HttpContext context, IConfiguration configuration,
        JsonElement input, string? action)
    {
        if (input.ValueKind != JsonValueKind.Object || action is null
            || action is "create_space" or "update_space" or "delete_space" or "undo_space_deletion" or "archive_space" or "restore_space" or "invite_member"
            || action is "read" or "get") return null;

        var boards = new List<long>();
        var lists = new List<long>();
        var notes = new List<long>();
        var tasks = new List<long>();
        var original = action == "create_board" && Id(input, "personal_space_id") is null
            && Id(input, "corporate_account_id") is null
            || action == "move_board" && Id(input, "target_space_id") is null;
        var spaceId = action == "create_board" ? Id(input, "personal_space_id")
            : action == "move_board" ? Id(input, "target_space_id") : null;
        Add(boards, input, "board_id");
        if (action == "create_task") Add(boards, input, "inbox_board_id");
        Add(lists, input, "list_id");
        Add(notes, input, "note_id");
        Add(tasks, input, "task_id");
        if (action == "reorder_workspace_item" || action == "reorder_grid")
        {
            Add(input, action == "reorder_grid" ? "id" : "item_id",
                action == "reorder_grid" ? "type" : "item_type", lists, notes);
            Add(input, action == "reorder_grid" ? "target_id" : "target_item_id",
                action == "reorder_grid" ? "target_type" : "target_item_type", lists, notes);
        }
        if (action is "pin" or "reorder_lists")
        {
            Add(input, "id", "type", lists, notes);
            Add(input, "target_id", "target_type", lists, notes);
        }
        if (action == "reorder_list") Add(lists, input, "target_list_id");
        if (action == "move_task") Add(lists, input, "target_list_id");
        if (action == "move_list") { Add(lists, input, "list_id"); Add(boards, input, "target_board_id"); }
        if (action == "move_note") Add(boards, input, "target_board_id");
        if (action == "reorder_task") Add(tasks, input, "target_task_id");
        if (action is "delete_board" or "delete_list")
        {
            if (action == "delete_board") Add(boards, input, "id");
            else Add(lists, input, "id");
        }
        if (action == "repeat_tasks" && input.TryGetProperty("series_id", out var series)
            && series.ValueKind == JsonValueKind.String && Guid.TryParse(series.GetString(), out var seriesId))
            return await Query(context, configuration, boards, lists, notes, tasks, spaceId, original, seriesId);
        if (boards.Count + lists.Count + notes.Count + tasks.Count == 0 && spaceId is null && !original) return null;
        return await Query(context, configuration, boards, lists, notes, tasks, spaceId, original, null);
    }

    private static long? Id(JsonElement input, string key) =>
        input.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetInt64(out var id) && id > 0
            ? id : null;

    private static void Add(List<long> ids, JsonElement input, string key)
    {
        if (Id(input, key) is long id) ids.Add(id);
    }

    private static void Add(JsonElement input, string idKey, string typeKey, List<long> lists, List<long> notes)
    {
        if (Id(input, idKey) is not long id || !input.TryGetProperty(typeKey, out var type)
            || type.ValueKind != JsonValueKind.String) return;
        if (type.GetString() == "list") lists.Add(id);
        else if (type.GetString() == "note") notes.Add(id);
    }

    private static async Task<IResult?> Query(HttpContext context, IConfiguration configuration,
        List<long> boards, List<long> lists, List<long> notes, List<long> tasks, long? spaceId, bool original, Guid? seriesId)
    {
        var connectionString = configuration.GetConnectionString("Workspace");
        if (string.IsNullOrWhiteSpace(connectionString)) return Results.StatusCode(503);
        try
        {
            await using var connection = new NpgsqlConnection(connectionString);
            await connection.OpenAsync(context.RequestAborted);
            await using var command = new NpgsqlCommand(Sql, connection);
            command.Parameters.AddWithValue("user_id", WorkspaceActor.From(context).Id);
            command.Parameters.AddWithValue("boards", boards.ToArray());
            command.Parameters.AddWithValue("lists", lists.ToArray());
            command.Parameters.AddWithValue("notes", notes.ToArray());
            command.Parameters.AddWithValue("tasks", tasks.ToArray());
            command.Parameters.Add("space_id", NpgsqlDbType.Bigint).Value = (object?)spaceId ?? DBNull.Value;
            command.Parameters.AddWithValue("original", original);
            command.Parameters.Add("series_id", NpgsqlDbType.Uuid).Value = (object?)seriesId ?? DBNull.Value;
            return await command.ExecuteScalarAsync(context.RequestAborted) is true
                ? Results.Json(new { success = false, error = "Пространство доступно только для просмотра. Сначала восстановите его." }, statusCode: 409)
                : null;
        }
        catch (NpgsqlException)
        {
            return Results.StatusCode(503);
        }
    }

    private const string Sql = """
        SELECT EXISTS (
            SELECT 1 FROM personal_spaces s
            WHERE s.user_id = @user_id AND (s.archived_at IS NOT NULL OR s.delete_mode = 'delayed' AND s.delete_at IS NOT NULL AND s.purged_at IS NULL)
              AND (s.id = @space_id OR s.is_original AND @original OR EXISTS (
                SELECT 1 FROM active_workspace_boards b
                WHERE b.user_id = @user_id AND b.corporate_account_id IS NULL
                  AND (b.personal_space_id = s.id OR s.is_original AND b.personal_space_id IS NULL)
                  AND (b.id = ANY(@boards) OR b.id IN (SELECT l.board_id FROM task_lists l WHERE l.id = ANY(@lists))
                    OR b.id IN (SELECT n.board_id FROM notes n WHERE n.id = ANY(@notes))
                    OR b.id IN (SELECT t.board_id FROM tasks t WHERE t.id = ANY(@tasks))
                    OR b.id IN (SELECT t.board_id FROM tasks t WHERE t.repeat_series_id = @series_id))
              ))
        )
        """;
}
