using Npgsql;

namespace Workspace.Api.Features.Workspaces.Tasks;

internal static class TaskHierarchyCopy
{
    internal static async Task RemapParents(NpgsqlConnection connection, NpgsqlTransaction transaction,
        long sourceListId, long copiedListId, CancellationToken cancellation)
    {
        await using var command = new NpgsqlCommand("""
            WITH original AS (
                SELECT id, parent_task_id, row_number() OVER (ORDER BY sort_order, id) AS position
                FROM tasks WHERE list_id = @source
            ), copied AS (
                SELECT id, row_number() OVER (ORDER BY sort_order, id) AS position
                FROM tasks WHERE list_id = @copy
            ), mapped AS (
                SELECT original.id AS source_id, original.parent_task_id, copied.id AS copied_id
                FROM original JOIN copied USING (position)
            )
            UPDATE tasks child SET parent_task_id = parent.copied_id
            FROM mapped child_map JOIN mapped parent ON parent.source_id = child_map.parent_task_id
            WHERE child.id = child_map.copied_id
            """, connection, transaction);
        command.Parameters.AddWithValue("source", sourceListId);
        command.Parameters.AddWithValue("copy", copiedListId);
        await command.ExecuteNonQueryAsync(cancellation);
    }
}
