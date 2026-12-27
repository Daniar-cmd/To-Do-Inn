using System.Data;
using System.Globalization;
using System.Text;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using Workspace.Api.Features.Workspaces.Tasks.Recurrence;

namespace Workspace.Api.Features.Workspaces.Tasks;

public static class TaskEndpoints
{
    public static void MapTaskEndpoints(this RouteGroupBuilder group)
    {
        group.MapPost("/tasks/toggle", ToggleTask);
        group.MapPost("/tasks/update", UpdateTask);
        group.MapPost("/tasks/create", CreateTaskEndpoint.Create);
        group.MapPost("/tasks/move", MoveReorderTaskEndpoint.Move);
        group.MapPost("/tasks/reorder", MoveReorderTaskEndpoint.Reorder);
        group.MapPost("/tasks/delete", TaskLifecycleEndpoint.Delete);
        group.MapPost("/tasks/stop-repeat", TaskLifecycleEndpoint.StopRepeat);
        group.MapPost("/tasks/repeat", RepeatTaskEndpoint.Run);
    }

    private static Task<IResult> ToggleTask(HttpContext context, IConfiguration configuration, ILoggerFactory loggerFactory) =>
        ChangeTask(context, configuration, loggerFactory, "toggle_task");

    private static Task<IResult> UpdateTask(HttpContext context, IConfiguration configuration, ILoggerFactory loggerFactory) =>
        ChangeTask(context, configuration, loggerFactory, "update_task");

    internal static bool TryId(JsonElement value, out long id)
    {
        id = 0;
        if (value.ValueKind == JsonValueKind.Number)
        {
            if (value.TryGetInt64(out id)) return id > 0;
            if (value.TryGetDouble(out var number) && number is >= 1 and < 1e14 && number == Math.Truncate(number))
            {
                id = (long)number;
                return true;
            }
        }
        else if (value.ValueKind == JsonValueKind.True)
        {
            id = 1;
            return true;
        }
        else if (value.ValueKind == JsonValueKind.String && WorkspacePreviewEndpoint.ParsePositiveId(value.GetString()) is long parsed)
        {
            id = parsed;
            return true;
        }
        return false;
    }

    internal static async Task<bool> CheckWriter(HttpContext context, NpgsqlConnection connection,
        NpgsqlTransaction transaction, long? taskId = null)
    {
        var writerActor = WorkspaceActor.From(context);
        var id = writerActor.Id;
        // The compatibility bridge already holds the workspace write lock for signed requests.
        if (writerActor.PasswordVersion is not long version)
        {
            await using var actor = new NpgsqlCommand("SELECT 1 FROM users WHERE id = @id", connection, transaction);
            actor.Parameters.AddWithValue("id", id);
            return await actor.ExecuteScalarAsync(context.RequestAborted) is not null;
        }
        if (taskId is null) return await writerActor.CheckWriteSession(transaction, context.RequestAborted);

        // A lifecycle change may touch a repeat series owned by a different member.
        // Lock both users in ID order before any task row locks, as the repeat runner locks the owner first.
        await using var writer = new NpgsqlCommand("""
            SELECT id, password_version FROM users
            WHERE id = @id OR id = (
                SELECT b.user_id FROM tasks t
                JOIN task_lists l ON l.id = t.list_id AND l.user_id = t.user_id AND l.board_id = t.board_id
                JOIN active_workspace_boards b ON b.id = l.board_id AND b.user_id = l.user_id
                JOIN corporate_account_members m ON m.corporate_account_id = b.corporate_account_id
                WHERE t.id = @task AND m.user_id = @id AND m.accepted_at IS NOT NULL
            )
            ORDER BY id FOR NO KEY UPDATE
            """, connection, transaction);
        writer.Parameters.AddWithValue("id", id);
        writer.Parameters.AddWithValue("task", taskId.Value);
        await using var row = await writer.ExecuteReaderAsync(context.RequestAborted);
        var authorized = false;
        while (await row.ReadAsync(context.RequestAborted))
            if (row.GetInt64(0) == id && row.GetInt64(1) == version) authorized = true;
        return authorized;
    }

    internal static async Task<IResult> ChangeTask(HttpContext context, IConfiguration configuration, ILoggerFactory loggerFactory, string expectedAction, JsonElement? supplied = null)
    {
        var userId = WorkspaceActor.From(context).Id;
        long taskId;
        bool completed = false;
        string? title = null;
        string? description = null;
        DateOnly? calendarDate = null;
        DateOnly? weekSource = null;
        bool calendarDeadline = false;
        bool replaceTime = false;
        TimeOnly? scheduledTime = null;
        bool replaceDuration = false;
        int? duration = null;
        TaskEditProperties? properties = null;
        try
        {
            using var document = supplied is null
                ? await JsonDocument.ParseAsync(context.Request.Body, cancellationToken: context.RequestAborted) : null;
            var input = supplied ?? document!.RootElement;
            if (input.ValueKind != JsonValueKind.Object
                || !input.TryGetProperty("action", out var action) || action.GetString() != expectedAction
                || !input.TryGetProperty("task_id", out var task) || !TryId(task, out taskId))
                return Error(422, expectedAction == "update_task"
                    ? "Название задачи должно содержать от 1 до 240 символов." : "Некорректная задача.");
            if (expectedAction == "toggle_task")
            {
                if (!input.TryGetProperty("is_completed", out var state)
                    || (state.ValueKind != JsonValueKind.True && state.ValueKind != JsonValueKind.False))
                    return Error(422, "Некорректная задача.");
                completed = state.GetBoolean();
            }
            else
            {
                if (!input.TryGetProperty("title", out var value) || value.ValueKind != JsonValueKind.String)
                    return Error(422, "Название задачи должно содержать от 1 до 240 символов.");
                title = value.GetString()!.Trim(' ', '\n', '\r', '\t', '\v', '\0');
                if (title.Length == 0 || title.EnumerateRunes().Count() > 240)
                    return Error(422, "Название задачи должно содержать от 1 до 240 символов.");
                if (input.TryGetProperty("description", out var annotation))
                {
                    if (annotation.ValueKind != JsonValueKind.String || annotation.GetString()!.EnumerateRunes().Count() > 2000)
                        return Error(422, "Аннотация должна содержать не более 2000 символов.");
                    description = annotation.GetString()!.Trim();
                }
                if (input.TryGetProperty("calendar_week_source", out var source))
                {
                    if (source.ValueKind != JsonValueKind.String
                        || !DateOnly.TryParseExact(source.GetString(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var original)
                        || !input.TryGetProperty("calendar_date", out _))
                        return Error(422, "Некорректная исходная дата.");
                    weekSource = original;
                }
                if (input.TryGetProperty("calendar_date", out var date))
                {
                    DateOnly parsed;
                    if (date.ValueKind != JsonValueKind.String || !(weekSource is { } start
                        ? DateOnly.TryParseExact(date.GetString(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out parsed)
                            && parsed.Year >= 1000 && parsed.DayNumber / 7 == start.DayNumber / 7
                        : CreateTaskEndpoint.TryCurrentDate(date.GetString()!, out parsed))
                        || !input.TryGetProperty("calendar_deadline", out var deadline)
                        || deadline.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                        return Error(422, "Выберите корректную дату, не раньше сегодняшнего дня.");
                    calendarDate = parsed;
                    calendarDeadline = deadline.GetBoolean();
                }
                if (input.TryGetProperty("scheduled_time", out var time))
                {
                    replaceTime = true;
                    if (time.ValueKind != JsonValueKind.Null)
                    {
                        if (time.ValueKind != JsonValueKind.String
                            || !TimeOnly.TryParseExact(time.GetString(), "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsedTime))
                            return Error(422, "Укажите корректное время задачи.");
                        scheduledTime = parsedTime;
                    }
                }
                if (!TaskSchedule.TryDuration(input, out replaceDuration, out duration)
                    || duration is not null && replaceTime && scheduledTime is null)
                    return Error(422, "Укажите время начала и продолжительность от 1 до 1440 минут.");
                if (input.TryGetProperty("edit_properties", out var edit) && edit.ValueKind == JsonValueKind.True)
                {
                    if (calendarDate is not null || !replaceTime || !replaceDuration
                        || !TaskEditProperties.TryRead(input, out properties)
                        || scheduledTime is not null && properties.Date is null && properties.Location is null
                        || duration is not null && properties.Date is null)
                        return Error(422, "Проверьте параметры задачи.");
                }
            }
        }
        catch (Exception exception) when (exception is JsonException || supplied is not null && exception is InvalidOperationException)
        {
            return Error(400, "Invalid JSON request");
        }
        catch (InvalidOperationException) { return Error(422, "Некорректная задача."); }

        var connectionString = configuration.GetConnectionString("Workspace");
        if (string.IsNullOrWhiteSpace(connectionString)) return Error(503, "Сервис задач временно недоступен.");
        try
        {
            await using var connection = new NpgsqlConnection(connectionString);
            await connection.OpenAsync(context.RequestAborted);
            await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.ReadCommitted, context.RequestAborted);
            if (!await TaskEndpoints.CheckWriter(context, connection, transaction))
                return Error(401, "Требуется войти в аккаунт.");
            const string findTask = """
                SELECT boards.id FROM tasks
                JOIN task_lists AS lists ON lists.id = tasks.list_id AND lists.user_id = tasks.user_id
                JOIN active_workspace_boards boards ON boards.id = lists.board_id AND boards.user_id = tasks.user_id
                WHERE tasks.id = @task_id AND (
                    (boards.user_id = @user_id AND boards.corporate_account_id IS NULL)
                    OR EXISTS (
                        SELECT 1 FROM corporate_account_members AS members
                        WHERE members.corporate_account_id = boards.corporate_account_id
                          AND members.user_id = @user_id AND members.accepted_at IS NOT NULL
                    )
                ) FOR UPDATE OF tasks
                """;
            long boardId;
            await using (var find = new NpgsqlCommand(findTask, connection, transaction))
            {
                find.Parameters.Add("task_id", NpgsqlDbType.Bigint).Value = taskId;
                find.Parameters.Add("user_id", NpgsqlDbType.Bigint).Value = userId;
                if (await find.ExecuteScalarAsync(context.RequestAborted) is not long id)
                    return Error(404, "Задача не найдена.");
                boardId = id;
            }
            if (completed || properties is not null || !string.IsNullOrEmpty(description))
            {
                const string hierarchySql = """
                    SELECT parent_task_id IS NOT NULL,
                        EXISTS (SELECT 1 FROM tasks child WHERE child.parent_task_id = task.id AND NOT child.is_completed)
                    FROM tasks task WHERE task.id = @task_id
                    """;
                await using var hierarchy = new NpgsqlCommand(hierarchySql, connection, transaction);
                hierarchy.Parameters.AddWithValue("task_id", taskId);
                await using var row = await hierarchy.ExecuteReaderAsync(context.RequestAborted);
                await row.ReadAsync(context.RequestAborted);
                if (completed && row.GetBoolean(1))
                    return Error(409, "Сначала выполните все подзадачи.");
                if (row.GetBoolean(0) && (!string.IsNullOrEmpty(description)
                    || properties is { Urgency: > 0 } or { Location: not null } or { Repeat: not null }))
                    return Error(422, "Для подзадачи недоступны аннотация, локация, срочность и повторение.");
            }
            if (properties is not null)
                return await properties.Save(transaction, boardId, taskId, title!, description, scheduledTime, duration, context.RequestAborted);

            var updateSql = expectedAction == "toggle_task"
                ? "UPDATE tasks SET is_completed = @completed WHERE id = @task_id"
                : """
                  UPDATE tasks
                  SET title = CASE WHEN @week_source IS NULL THEN @title ELSE title END,
                      description = COALESCE(@description, description),
                      due_date = CASE WHEN NOT @calendar_deadline THEN COALESCE(@calendar_date, due_date) ELSE due_date END,
                      deadline = CASE WHEN @calendar_deadline THEN COALESCE(@calendar_date, deadline) ELSE deadline END,
                      scheduled_time = CASE WHEN @replace_time THEN @scheduled_time ELSE scheduled_time END,
                      duration_minutes = CASE
                          WHEN @replace_time AND @scheduled_time IS NULL THEN NULL
                          WHEN @replace_duration THEN @duration
                          ELSE duration_minutes END
                  WHERE id = @task_id
                    AND (@scheduled_time IS NULL OR due_date IS NOT NULL OR deadline IS NOT NULL OR NULLIF(location, '') IS NOT NULL)
                    AND (@duration IS NULL OR (due_date IS NOT NULL OR deadline IS NOT NULL)
                         AND (CASE WHEN @replace_time THEN @scheduled_time ELSE scheduled_time END) IS NOT NULL)
                    AND (@week_source IS NULL OR @week_source = CASE WHEN @calendar_deadline THEN deadline ELSE due_date END)
                    AND (@calendar_date IS NULL OR CASE WHEN @calendar_deadline THEN deadline IS NOT NULL ELSE due_date IS NOT NULL END)
                  """;
            await using (var update = new NpgsqlCommand(updateSql, connection, transaction))
            {
                if (expectedAction == "toggle_task")
                    update.Parameters.Add("completed", NpgsqlDbType.Boolean).Value = completed;
                else
                {
                    update.Parameters.Add("title", NpgsqlDbType.Varchar).Value = title!;
                    update.Parameters.Add("description", NpgsqlDbType.Text).Value = (object?)description ?? DBNull.Value;
                    update.Parameters.Add("week_source", NpgsqlDbType.Date).Value = (object?)weekSource ?? DBNull.Value;
                    update.Parameters.Add("calendar_date", NpgsqlDbType.Date).Value = (object?)calendarDate ?? DBNull.Value;
                    update.Parameters.Add("calendar_deadline", NpgsqlDbType.Boolean).Value = calendarDeadline;
                    update.Parameters.Add("replace_time", NpgsqlDbType.Boolean).Value = replaceTime;
                    update.Parameters.Add("scheduled_time", NpgsqlDbType.Time).Value = (object?)scheduledTime ?? DBNull.Value;
                    update.Parameters.Add("replace_duration", NpgsqlDbType.Boolean).Value = replaceDuration;
                    update.Parameters.Add("duration", NpgsqlDbType.Integer).Value = (object?)duration ?? DBNull.Value;
                }
                update.Parameters.Add("task_id", NpgsqlDbType.Bigint).Value = taskId;
                if (await update.ExecuteNonQueryAsync(context.RequestAborted) == 0)
                    return Error(409, "Параметры задачи изменились. Обновите календарь и попробуйте снова.");
            }
            await transaction.CommitAsync(context.RequestAborted);
            return Results.Json(new { success = true, data = new { updated = true } });
        }
        catch (Exception exception) when (exception is NpgsqlException or TimeoutException)
        {
            loggerFactory.CreateLogger("WorkspaceTasks").LogError(exception, "Task change failed: {Action}", expectedAction);
            return Error(503, "Сервис задач временно недоступен.");
        }
    }

    private static IResult Error(int status, string message) =>
        Results.Json(new { success = false, error = message }, statusCode: status);
}
