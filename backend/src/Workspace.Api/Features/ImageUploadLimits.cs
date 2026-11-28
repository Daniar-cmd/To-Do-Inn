namespace Workspace.Api.Features;

internal static class ImageUploadLimits
{
    internal const int MaxMiB = 5;
    internal const int FileBytes = MaxMiB * 1024 * 1024;
    internal const int Base64Characters = ((FileBytes + 2) / 3) * 4;
    // Allow room for the encoded file, data URI and the other fields in the request.
    internal const int JsonRequestBytes = 7_500_000;
}
