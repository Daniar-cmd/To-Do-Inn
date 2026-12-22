using System.Text.Json;

namespace Workspace.Api.Features.Workspaces.Tasks;

internal static class TaskSchedule
{
    internal static bool TryDuration(JsonElement input, out bool supplied, out int? duration)
    {
        duration = null;
        supplied = input.TryGetProperty("duration_minutes", out var value);
        if (!supplied || value.ValueKind == JsonValueKind.Null) return true;
        if (value.ValueKind != JsonValueKind.Number || !value.TryGetInt32(out var minutes)
            || minutes is < 1 or > 1440) return false;
        duration = minutes;
        return true;
    }
}
