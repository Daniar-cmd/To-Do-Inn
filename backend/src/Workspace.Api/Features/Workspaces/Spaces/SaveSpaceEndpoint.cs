using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Workspace.Api.Features.Workspaces.Spaces;

internal static partial class SaveSpaceEndpoint
{
    private static readonly HashSet<string> Icons = [
        "user", "home", "boards", "star", "flag", "calendar", "activity", "inbox",
        "note", "list", "target", "timer", "flame", "location", "cloud", "attachment",
        "compass", "plane", "book", "code", "coffee", "leaf", "camera", "headphones",
        "mountain", "palette", "sparkle", "suitcase", "heart", "bicycle", "paw", "rocket"
    ];

    internal static async Task<IResult> Save(HttpContext context, IConfiguration configuration, ILoggerFactory loggerFactory, JsonElement input, bool update)
    {
        var spaceId = update ? WorkspacePreviewEndpoint.Id(input, "space_id", 0) : null;
        if (spaceId is 0) return Error(422, "Некорректное пространство.");
        var name = WorkspacePreviewEndpoint.Text(input, "name")?.Trim();
        var description = WorkspacePreviewEndpoint.Text(input, "description", "")?.Trim();
        var icon = WorkspacePreviewEndpoint.Text(input, "icon", "user");
        var accent = WorkspacePreviewEndpoint.Text(input, "accent", "#465de3")?.ToLowerInvariant();
        if (string.IsNullOrEmpty(name) || name.EnumerateRunes().Count() > 60 || name.Any(WorkspacePreviewEndpoint.IsControl)
            || description is null || description.EnumerateRunes().Count() > 240 || description.Any(character => character is not ('\n' or '\r') && WorkspacePreviewEndpoint.IsControl(character)))
            return Error(422, "Введите название до 60 символов и краткое описание до 240 символов.");
        if (accent is null || accent != "monochrome" && !HexColor().IsMatch(accent))
            return Error(422, "Выберите цвет в формате RGB или Monochrome.");

        string? svg = null;
        if (icon == "custom")
        {
            var encoded = WorkspacePreviewEndpoint.Text(input, "icon_svg");
            svg = encoded is null ? null : SpaceIcon.Read(encoded);
            if (svg is null) return Error(422, "Используйте SVG до 4 КБ с viewBox и простыми фигурами без стилей и ссылок.");
        }
        else if (icon is null || !Icons.Contains(icon))
        {
            return Error(422, "Выберите иконку пространства.");
        }

        var connectionString = configuration.GetConnectionString("Workspace");
        if (string.IsNullOrWhiteSpace(connectionString)) return Error(503, "Пространства временно недоступны.");
        var cancellation = context.RequestAborted;
        var actor = WorkspaceActor.From(context);
        try
        {
            await using var connection = new NpgsqlConnection(connectionString);
            await connection.OpenAsync(cancellation);
            await using var transaction = await connection.BeginTransactionAsync(cancellation);
            if (!await actor.CheckWriteSession(transaction, cancellation)) return Error(401, "Требуется войти в аккаунт.");

            if (update)
            {
                spaceId = await PersonalSpaceTarget.Resolve(transaction, actor.Id, spaceId, cancellation);
                if (spaceId is null) return Error(404, "Пространство не найдено.");
            }

            await using var command = new NpgsqlCommand(update ? UpdateSql : CreateSql, connection, transaction);
            if (update) command.Parameters.AddWithValue("space_id", spaceId!.Value);
            command.Parameters.AddWithValue("user_id", actor.Id);
            command.Parameters.AddWithValue("name", name);
            command.Parameters.AddWithValue("description", description);
            command.Parameters.AddWithValue("icon", icon);
            command.Parameters.Add("svg", NpgsqlTypes.NpgsqlDbType.Text).Value = (object?)svg ?? DBNull.Value;
            command.Parameters.AddWithValue("accent", accent);
            var result = (long?)await command.ExecuteScalarAsync(cancellation);
            if (result is null) return Error(404, "Доступное для редактирования пространство не найдено.");
            await transaction.CommitAsync(cancellation);
            return update
                ? Results.Json(new { success = true, data = new { space_id = result.Value } })
                : Results.Json(new { success = true, data = new { board_id = result.Value } }, statusCode: 201);
        }
        catch (Exception exception) when (exception is NpgsqlException or TimeoutException)
        {
            loggerFactory.CreateLogger(nameof(SaveSpaceEndpoint)).LogError(exception, "Personal space save failed");
            return Error(503, "Пространства временно недоступны.");
        }
    }

    private static IResult Error(int status, string message) =>
        Results.Json(new { success = false, error = message }, statusCode: status);

    private const string CreateSql = """
        WITH space AS (
            INSERT INTO personal_spaces (user_id, name, description, icon, icon_svg, accent)
            VALUES (@user_id, @name, @description, @icon, @svg, @accent) RETURNING id
        )
        INSERT INTO boards (user_id, personal_space_id, name, description, board_type)
        SELECT @user_id, id, 'Первая доска', '', 'personal' FROM space RETURNING id
        """;

    private const string UpdateSql = """
        UPDATE personal_spaces SET name = @name, description = @description, icon = @icon, icon_svg = @svg, accent = @accent
        WHERE id = @space_id AND user_id = @user_id AND delete_at IS NULL AND archived_at IS NULL
        RETURNING id
        """;

    [GeneratedRegex(@"\A#[0-9a-f]{6}\z", RegexOptions.CultureInvariant)]
    private static partial Regex HexColor();
}
