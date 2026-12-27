using System.Data;
using System.Globalization;
using System.Text;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using Workspace.Api.Features.Workspaces.Boards;

namespace Workspace.Api.Features.Workspaces.Tasks;

public static class CreateTaskEndpoint
{
    private static readonly char[] TrimChars = [' ', '\n', '\r', '\t', '\v', '\0'];

    public static Task<IResult> Create(HttpContext context, IConfiguration configuration, ILoggerFactory loggerFactory) =>
        CreateFromInput(context, configuration, loggerFactory, null);

    internal static async Task<IResult> CreateFromInput(HttpContext context, IConfiguration configuration,
        ILoggerFactory loggerFactory, JsonElement? supplied)
    {
        var userId = WorkspaceActor.From(context).Id;
        long listId = 0;
        long inboxBoardId = 0;
        var inboxName = WorkspaceInbox.ListName;
        var inboxDescription = "";

        string title;
        string description;
        bool important;
        short urgency;
        string newFlagName;
        long? flagId;
        DateOnly? dueDate;
        DateOnly? deadline;
        string? dueText;
        string? deadlineText;
        string? repeat;
        string? location;
        TimeOnly? scheduledTime;
        int? duration;
        bool hasFlag;
        long? parentTaskId;

        try
        {
            using var document = supplied is null
                ? await JsonDocument.ParseAsync(context.Request.Body, cancellationToken: context.RequestAborted) : null;
            var input = supplied ?? document!.RootElement;
            if (input.ValueKind != JsonValueKind.Object
                || !input.TryGetProperty("action", out var action) || action.ValueKind != JsonValueKind.String
                || action.GetString() != "create_task"
                || !input.TryGetProperty("title", out var titleValue) || titleValue.ValueKind != JsonValueKind.String)
                return Error(422, "Введите название задачи (не более 240 символов).");
            var targetsList = input.TryGetProperty("list_id", out var list);
            var targetsInbox = input.TryGetProperty("inbox_board_id", out var inboxBoard);
            if (targetsList == targetsInbox
                || targetsList && !TaskEndpoints.TryId(list, out listId)
                || targetsInbox && (inboxBoard.ValueKind != JsonValueKind.Number || !inboxBoard.TryGetInt64(out inboxBoardId) || inboxBoardId <= 0))
                return Error(422, "Выберите список или входящие.");

            if (input.TryGetProperty("inbox_calendar_day", out var calendarDay))
            {
                if (!targetsInbox || calendarDay.ValueKind is not (JsonValueKind.Null or JsonValueKind.String))
                    return Error(422, "Проверьте дату календаря.");
                inboxName = WorkspaceInbox.CalendarListName;
                inboxDescription = WorkspaceInbox.CalendarListDescription;
                if (calendarDay.ValueKind == JsonValueKind.String)
                {
                    if (!DateOnly.TryParseExact(calendarDay.GetString(), "yyyy-MM-dd", CultureInfo.InvariantCulture,
                        DateTimeStyles.None, out var day))
                        return Error(422, "Проверьте дату календаря.");
                    inboxName = day.ToString("dd.MM.yyyy", CultureInfo.InvariantCulture);
                }
            }

            title = titleValue.GetString()!.Trim(TrimChars);
            if (title.Length == 0 || title.EnumerateRunes().Count() > 240)
                return Error(422, "Введите название задачи (не более 240 символов).");
            parentTaskId = input.TryGetProperty("parent_task_id", out var parent) && parent.ValueKind != JsonValueKind.Null
                ? TaskEndpoints.TryId(parent, out var parsedParent) ? parsedParent : -1
                : null;
            if (parentTaskId == -1) return Error(422, "Некорректная родительская задача.");

            if (!TryOptionalString(input, "description", out description)
                || description.EnumerateRunes().Count() > 2000
                || !TryOptionalBool(input, "is_important", out important)
                || !TryUrgency(input, out urgency)
                || !TryOptionalString(input, "new_flag_name", out newFlagName)
                || !TryNullableString(input, "location", out location)
                || (location is not null && (location.EnumerateRunes().Count() > 160 || HasControls(location)))
                || !TryNullableString(input, "scheduled_time", out var timeText)
                || (timeText is not null && !TimeOnly.TryParseExact(timeText, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _))
                || !TryNullableString(input, "repeat_interval", out repeat)
                || (repeat is not null && repeat is not ("daily" or "weekly" or "monthly" or "yearly")))
                return Error(422, "Проверьте параметры задачи.");

            description = description.Trim(TrimChars);
            location = location?.Trim(TrimChars);
            if (location == "") location = null;
            scheduledTime = timeText is null ? null : TimeOnly.ParseExact(timeText, "HH:mm", CultureInfo.InvariantCulture);

            newFlagName = newFlagName.Trim(TrimChars);
            var flagValue = input.TryGetProperty("flag_id", out var selected) ? selected : default;
            hasFlag = flagValue.ValueKind is not (JsonValueKind.Undefined or JsonValueKind.Null);
            if (newFlagName.EnumerateRunes().Count() > 40 || HasControls(newFlagName)
                || (newFlagName != "" && hasFlag))
                return Error(422, "Проверьте выбранный флаг.");
            flagId = hasFlag && TaskEndpoints.TryId(flagValue, out var parsedFlag) ? parsedFlag : null;

            if (!TryNullableString(input, "due_date", out dueText)
                || (dueText is not null && !TryCurrentDate(dueText, out _)))
                return Error(422, "Выберите корректную дату, не раньше сегодняшнего дня.");
            if (!TryNullableString(input, "deadline", out deadlineText)
                || (deadlineText is not null && !TryCurrentDate(deadlineText, out _)))
                return Error(422, "Выберите корректный дедлайн, не раньше сегодняшнего дня.");
            dueDate = dueText is null ? null : DateOnly.ParseExact(dueText, "yyyy-MM-dd", CultureInfo.InvariantCulture);
            deadline = deadlineText is null ? null : DateOnly.ParseExact(deadlineText, "yyyy-MM-dd", CultureInfo.InvariantCulture);
            if ((dueDate is not null && deadline is not null)
                || (repeat is not null && dueDate is null && deadline is null))
                return Error(422, "Выберите одну дату или дедлайн для задачи с повторением.");
            var hasDate = dueDate is not null || deadline is not null;
            if (scheduledTime is not null && !hasDate && location is null)
                return Error(422, "Сначала укажите дату задачи.");
            if (!TaskSchedule.TryDuration(input, out _, out duration)
                || duration is not null && (!hasDate || scheduledTime is null))
                return Error(422, "Укажите время начала и продолжительность от 1 до 1440 минут.");
            if (parentTaskId is not null && (description.Length > 0 || !string.IsNullOrEmpty(location) || urgency != 0 || repeat is not null))
                return Error(422, "Для подзадачи недоступны аннотация, локация, срочность и повторение.");
        }
        catch (Exception exception) when (exception is JsonException || supplied is not null && exception is InvalidOperationException)
        {
            return Error(400, "Invalid JSON request");
        }

        var connectionString = configuration.GetConnectionString("Workspace");
        if (string.IsNullOrWhiteSpace(connectionString)) return Error(503, "Сервис задач временно недоступен.");
        try
        {
            await using var connection = new NpgsqlConnection(connectionString);
            await connection.OpenAsync(context.RequestAborted);
            await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.ReadCommitted, context.RequestAborted);
            if (!await TaskEndpoints.CheckWriter(context, connection, transaction))
                return Error(401, "Требуется войти в аккаунт.");

            const string boardAccess = """
                ((boards.user_id = @user_id AND boards.corporate_account_id IS NULL)
                 OR EXISTS (
                    SELECT 1 FROM corporate_account_members AS members
                    WHERE members.corporate_account_id = boards.corporate_account_id
                      AND members.user_id = @user_id AND members.accepted_at IS NOT NULL
                 ))
                """;
            if (inboxBoardId > 0)
            {
                const string ensureInboxSql = """
                    INSERT INTO task_lists (user_id, board_id, name, description)
                    SELECT boards.user_id, boards.id, @inbox_name, @description
                    FROM active_workspace_boards boards
                    WHERE boards.id = @inbox_board_id AND
                    """ + " " + boardAccess + " ON CONFLICT (board_id, name) DO NOTHING";
                await using var ensureInbox = new NpgsqlCommand(ensureInboxSql, connection, transaction);
                ensureInbox.Parameters.AddWithValue("inbox_board_id", inboxBoardId);
                ensureInbox.Parameters.AddWithValue("inbox_name", inboxName);
                ensureInbox.Parameters.AddWithValue("description", inboxDescription);
                ensureInbox.Parameters.AddWithValue("user_id", userId);
                await ensureInbox.ExecuteNonQueryAsync(context.RequestAborted);
            }

            const string findListSql = """
                SELECT lists.board_id, boards.user_id, lists.id, lists.description FROM task_lists AS lists
                JOIN active_workspace_boards boards ON boards.id = lists.board_id AND boards.user_id = lists.user_id
                WHERE (lists.id = @list_id OR lists.board_id = @inbox_board_id AND lists.name = @inbox_name)
                  AND
                """ + " " + boardAccess;
            long boardId;
            long ownerId;
            await using (var findList = new NpgsqlCommand(findListSql, connection, transaction))
            {
                findList.Parameters.Add("list_id", NpgsqlDbType.Bigint).Value = listId;
                findList.Parameters.Add("user_id", NpgsqlDbType.Bigint).Value = userId;
                findList.Parameters.AddWithValue("inbox_board_id", inboxBoardId);
                findList.Parameters.AddWithValue("inbox_name", inboxName);
                await using var reader = await findList.ExecuteReaderAsync(context.RequestAborted);
                if (!await reader.ReadAsync(context.RequestAborted)) return Error(404, "Список не найден.");
                boardId = reader.GetInt64(0);
                ownerId = reader.GetInt64(1);
                listId = reader.GetInt64(2);
                if (inboxDescription.Length > 0 && reader.GetString(3) != inboxDescription)
                    return Error(409, "Список с таким названием уже есть на доске. Выберите его через кнопку «Доска».");
            }

            // Serializes append order for members who create tasks in the same shared list.
            await using (var lockList = new NpgsqlCommand("SELECT pg_advisory_xact_lock(@list_id)", connection, transaction))
            {
                lockList.Parameters.Add("list_id", NpgsqlDbType.Bigint).Value = listId;
                await lockList.ExecuteScalarAsync(context.RequestAborted);
            }
            if (parentTaskId is not null)
            {
                await using var findParent = new NpgsqlCommand("SELECT is_completed FROM tasks WHERE id = @parent AND list_id = @list AND user_id = @owner AND board_id = @board AND parent_task_id IS NULL FOR UPDATE", connection, transaction);
                findParent.Parameters.Add("parent", NpgsqlDbType.Bigint).Value = parentTaskId.Value;
                findParent.Parameters.Add("list", NpgsqlDbType.Bigint).Value = listId;
                findParent.Parameters.Add("owner", NpgsqlDbType.Bigint).Value = ownerId;
                findParent.Parameters.Add("board", NpgsqlDbType.Bigint).Value = boardId;
                if (await findParent.ExecuteScalarAsync(context.RequestAborted) is not bool parentCompleted)
                    return Error(404, "Родительская задача не найдена в этом списке.");
                if (parentCompleted) return Error(409, "Сначала верните родительскую задачу в активные.");
            }

            if (newFlagName.Length == 0 && hasFlag && flagId is null) return Error(404, "Флаг не найден.");
            var flag = await WorkspaceFlags.ResolveFlag(transaction, boardId,
                newFlagName.Length > 0 ? null : flagId, newFlagName, context.RequestAborted);
            if ((hasFlag || newFlagName.Length > 0) && flag is null) return Error(404, "Флаг не найден.");
            flagId = flag?.Id;

            long order;
            await using (var findOrder = new NpgsqlCommand("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM tasks WHERE user_id = @owner AND list_id = @list", connection, transaction))
            {
                findOrder.Parameters.Add("owner", NpgsqlDbType.Bigint).Value = ownerId;
                findOrder.Parameters.Add("list", NpgsqlDbType.Bigint).Value = listId;
                order = (long)(await findOrder.ExecuteScalarAsync(context.RequestAborted))!;
            }

            const string insertTaskSql = """
                INSERT INTO tasks (user_id, list_id, board_id, title, description, is_important, urgency,
                    flag_id, due_date, deadline, location, scheduled_time, duration_minutes, repeat_interval,
                    repeat_series_id, repeat_anchor_date, sort_order, parent_task_id)
                VALUES (@owner, @list, @board, @title, @description, @important, @urgency,
                    @flag, @due_date, @deadline, @location, @scheduled_time, @duration, @repeat,
                    @series, @anchor, @sort_order, @parent) RETURNING id
                """;
            long taskId;
            await using (var insertTask = new NpgsqlCommand(insertTaskSql, connection, transaction))
            {
                insertTask.Parameters.Add("owner", NpgsqlDbType.Bigint).Value = ownerId;
                insertTask.Parameters.Add("list", NpgsqlDbType.Bigint).Value = listId;
                insertTask.Parameters.Add("board", NpgsqlDbType.Bigint).Value = boardId;
                insertTask.Parameters.Add("title", NpgsqlDbType.Varchar).Value = title;
                insertTask.Parameters.Add("description", NpgsqlDbType.Text).Value = description;
                insertTask.Parameters.Add("important", NpgsqlDbType.Boolean).Value = important;
                insertTask.Parameters.Add("urgency", NpgsqlDbType.Smallint).Value = urgency;
                insertTask.Parameters.Add("flag", NpgsqlDbType.Bigint).Value = (object?)flagId ?? DBNull.Value;
                insertTask.Parameters.Add("due_date", NpgsqlDbType.Date).Value = (object?)dueDate ?? DBNull.Value;
                insertTask.Parameters.Add("deadline", NpgsqlDbType.Date).Value = (object?)deadline ?? DBNull.Value;
                insertTask.Parameters.Add("location", NpgsqlDbType.Varchar).Value = (object?)location ?? DBNull.Value;
                insertTask.Parameters.Add("scheduled_time", NpgsqlDbType.Time).Value = (object?)scheduledTime ?? DBNull.Value;
                insertTask.Parameters.Add("duration", NpgsqlDbType.Integer).Value = (object?)duration ?? DBNull.Value;
                insertTask.Parameters.Add("repeat", NpgsqlDbType.Varchar).Value = (object?)repeat ?? DBNull.Value;
                insertTask.Parameters.Add("series", NpgsqlDbType.Uuid).Value = repeat is null ? DBNull.Value : Guid.NewGuid();
                insertTask.Parameters.Add("anchor", NpgsqlDbType.Date).Value = (object?)(dueDate ?? deadline) ?? DBNull.Value;
                insertTask.Parameters.Add("sort_order", NpgsqlDbType.Bigint).Value = order;
                insertTask.Parameters.Add("parent", NpgsqlDbType.Bigint).Value = (object?)parentTaskId ?? DBNull.Value;
                taskId = (long)(await insertTask.ExecuteScalarAsync(context.RequestAborted))!;
            }
            await transaction.CommitAsync(context.RequestAborted);

            var task = new Dictionary<string, object?>
            {
                ["id"] = taskId, ["list_id"] = listId, ["parent_task_id"] = parentTaskId,
                ["title"] = title, ["is_completed"] = false,
                ["description"] = description, ["is_important"] = important, ["urgency"] = urgency,
                ["due_date"] = dueText, ["deadline"] = deadlineText, ["location"] = location,
                ["scheduled_time"] = scheduledTime?.ToString("HH:mm:ss", CultureInfo.InvariantCulture),
                ["duration_minutes"] = duration,
                ["flag"] = flag is null ? null : new { id = flag.Id, name = flag.Name, color = flag.Color },
            };
            if (repeat is not null) task["repeat_interval"] = repeat;
            return Results.Json(new { success = true, data = new { task } }, statusCode: 201);
        }
        catch (PostgresException exception) when (exception.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            return Error(409, "Это название уже используется. Выберите другое.");
        }
        catch (Exception exception) when (exception is NpgsqlException or TimeoutException)
        {
            loggerFactory.CreateLogger("WorkspaceTasks").LogError(exception, "Task creation failed");
            return Error(503, "Сервис задач временно недоступен.");
        }
    }

    internal static bool TryOptionalString(JsonElement input, string key, out string value)
    {
        if (!input.TryGetProperty(key, out var item) || item.ValueKind == JsonValueKind.Null)
        {
            value = "";
            return true;
        }
        value = item.ValueKind == JsonValueKind.String ? item.GetString()! : "";
        return item.ValueKind == JsonValueKind.String;
    }

    internal static bool TryNullableString(JsonElement input, string key, out string? value)
    {
        if (!input.TryGetProperty(key, out var item) || item.ValueKind == JsonValueKind.Null)
        {
            value = null;
            return true;
        }
        value = item.ValueKind == JsonValueKind.String ? item.GetString() : null;
        return item.ValueKind == JsonValueKind.String;
    }

    internal static bool TryOptionalBool(JsonElement input, string key, out bool value)
    {
        value = false;
        if (!input.TryGetProperty(key, out var item) || item.ValueKind == JsonValueKind.Null) return true;
        if (item.ValueKind is not (JsonValueKind.True or JsonValueKind.False)) return false;
        value = item.GetBoolean();
        return true;
    }

    internal static bool TryUrgency(JsonElement input, out short value)
    {
        value = 0;
        if (!input.TryGetProperty("urgency", out var item) || item.ValueKind == JsonValueKind.Null) return true;
        if (item.ValueKind != JsonValueKind.Number || !item.TryGetInt32(out var number) || number is < 0 or > 4) return false;
        value = (short)number;
        return true;
    }

    internal static bool TryCurrentDate(string value, out DateOnly date)
    {
        date = default;
        return value.Length == 10 && DateOnly.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date)
            && date.Year >= 1000 && date >= DateOnly.FromDateTime(DateTime.UtcNow);
    }

    internal static bool HasControls(string value) => value.Any(character => character is <= '\x1F' or '\x7F');

    private static IResult Error(int status, string message) =>
        Results.Json(new { success = false, error = message }, statusCode: status);
}
