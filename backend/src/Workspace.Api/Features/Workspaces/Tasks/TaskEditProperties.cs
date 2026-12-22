using System.Globalization;
using System.Text;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using Workspace.Api.Features.Workspaces.Boards;

namespace Workspace.Api.Features.Workspaces.Tasks;

internal sealed record TaskEditProperties(
    bool Important, short Urgency, string? Location, long? FlagId, string FlagName,
    DateOnly? Due, DateOnly? Deadline, string? Repeat)
{
    internal DateOnly? Date => Due ?? Deadline;

    internal static bool TryRead(JsonElement input, out TaskEditProperties properties)
    {
        properties = null!;
        if (!CreateTaskEndpoint.TryOptionalBool(input, "is_important", out var important)
            || !CreateTaskEndpoint.TryUrgency(input, out var urgency)
            || !CreateTaskEndpoint.TryNullableString(input, "location", out var location)
            || !CreateTaskEndpoint.TryOptionalString(input, "new_flag_name", out var flagName)
            || !CreateTaskEndpoint.TryNullableString(input, "repeat_interval", out var repeat)
            || repeat is not (null or "daily" or "weekly" or "monthly" or "yearly")
            || !ReadDate(input, "due_date", out var due) || !ReadDate(input, "deadline", out var deadline)
            || repeat is not null && due is null && deadline is null)
            return false;

        flagName = flagName.Trim();
        location = location?.Trim();
        if (flagName.EnumerateRunes().Count() > 40 || CreateTaskEndpoint.HasControls(flagName)
            || location is not null && (location.EnumerateRunes().Count() > 160 || CreateTaskEndpoint.HasControls(location)))
            return false;

        long? flagId = null;
        if (input.TryGetProperty("flag_id", out var flag) && flag.ValueKind != JsonValueKind.Null)
        {
            if (flagName.Length != 0 || !TaskEndpoints.TryId(flag, out var id)) return false;
            flagId = id;
        }
        properties = new(important, urgency, location is "" ? null : location, flagId, flagName, due, deadline, repeat);
        return true;
    }

    private static bool ReadDate(JsonElement input, string name, out DateOnly? value)
    {
        value = null;
        if (!CreateTaskEndpoint.TryNullableString(input, name, out var text)) return false;
        if (text is null) return true;
        if (!DateOnly.TryParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date)
            || date.Year < 1000) return false;
        value = date;
        return true;
    }

    internal async Task<IResult> Save(NpgsqlTransaction transaction, long boardId, long taskId,
        string title, string? description, TimeOnly? start, int? duration, CancellationToken cancellation)
    {
        var flag = await WorkspaceFlags.ResolveFlag(transaction, boardId, FlagId, FlagName, cancellation);
        if ((FlagId is not null || FlagName.Length != 0) && flag is null)
            return Results.Json(new { success = false, error = "Флаг не найден." }, statusCode: 404);

        Guid? previousSeries;
        bool restartRepeat;
        const string readSql = """
            SELECT repeat_series_id, repeat_interval,
                EXISTS (SELECT 1 FROM tasks newer WHERE newer.user_id = task.user_id
                    AND newer.repeat_series_id = task.repeat_series_id AND newer.repeat_sequence > task.repeat_sequence)
            FROM tasks task WHERE id = @id
            """;
        await using (var read = new NpgsqlCommand(readSql, transaction.Connection, transaction))
        {
            read.Parameters.AddWithValue("id", taskId);
            await using var row = await read.ExecuteReaderAsync(cancellation);
            await row.ReadAsync(cancellation);
            var prior = row.IsDBNull(1) ? null : row.GetString(1);
            previousSeries = prior is null || row.IsDBNull(0) ? null : row.GetGuid(0);
            restartRepeat = prior != Repeat;
            if (restartRepeat && prior is not null && row.GetBoolean(2))
                return Results.Json(new { success = false, error = "Измените повторение у последней задачи серии." }, statusCode: 409);
        }

        const string sql = """
            UPDATE tasks
            SET title = @title, description = COALESCE(@description, description),
                is_important = @important, urgency = @urgency, location = @location, flag_id = @flag,
                due_date = @due, deadline = @deadline, scheduled_time = @start, duration_minutes = @duration,
                repeat_interval = @repeat,
                repeat_series_id = CASE WHEN @restart AND @repeat IS NOT NULL THEN @series ELSE repeat_series_id END,
                repeat_sequence = CASE WHEN @restart AND @repeat IS NOT NULL THEN 0 ELSE repeat_sequence END,
                repeat_anchor_date = CASE WHEN @restart AND @repeat IS NOT NULL
                    THEN COALESCE(@due, @deadline) ELSE repeat_anchor_date END
            WHERE id = @id
                AND (@due IS NULL OR @due >= @today OR @due = due_date OR @due = deadline)
                AND (@deadline IS NULL OR @deadline >= @today OR @deadline = due_date OR @deadline = deadline)
                AND (@due IS NULL OR @deadline IS NULL OR (@due = due_date AND @deadline = deadline))
            """;
        await using var update = new NpgsqlCommand(sql, transaction.Connection, transaction);
        void Add(string name, NpgsqlDbType type, object? value) =>
            update.Parameters.Add(name, type).Value = value ?? DBNull.Value;
        Add("id", NpgsqlDbType.Bigint, taskId);
        Add("title", NpgsqlDbType.Varchar, title);
        Add("description", NpgsqlDbType.Text, description);
        Add("important", NpgsqlDbType.Boolean, Important);
        Add("urgency", NpgsqlDbType.Smallint, Urgency);
        Add("location", NpgsqlDbType.Varchar, Location);
        Add("flag", NpgsqlDbType.Bigint, flag?.Id);
        Add("due", NpgsqlDbType.Date, Due);
        Add("deadline", NpgsqlDbType.Date, Deadline);
        Add("start", NpgsqlDbType.Time, start);
        Add("duration", NpgsqlDbType.Integer, duration);
        Add("repeat", NpgsqlDbType.Varchar, Repeat);
        Add("restart", NpgsqlDbType.Boolean, restartRepeat);
        Add("series", NpgsqlDbType.Uuid, Guid.NewGuid());
        Add("today", NpgsqlDbType.Date, DateOnly.FromDateTime(DateTime.UtcNow));
        if (await update.ExecuteNonQueryAsync(cancellation) == 0)
            return Results.Json(new { success = false, error = "Проверьте дату и дедлайн задачи." }, statusCode: 422);

        if (restartRepeat && previousSeries is { } series)
        {
            await using var stop = new NpgsqlCommand("""
                UPDATE tasks SET repeat_interval = NULL WHERE repeat_series_id = @series AND id <> @id
                    AND user_id = (SELECT user_id FROM tasks WHERE id = @id)
                """, transaction.Connection, transaction);
            stop.Parameters.AddWithValue("series", series);
            stop.Parameters.AddWithValue("id", taskId);
            await stop.ExecuteNonQueryAsync(cancellation);
        }
        await transaction.CommitAsync(cancellation);
        return Results.Json(new { success = true, data = new { updated = true,
            task = new { flag = flag is null ? null : new { id = flag.Id, name = flag.Name, color = flag.Color } } } });
    }
}
