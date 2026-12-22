using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;

namespace DesktopHtml.Core.Ipc;

public static class RuntimeIpcDefaults
{
    /// <summary>
    /// Distinguishes instances: empty for the normal one, a tag for one running
    /// from its own <see cref="AppPaths.HomeVariable"/>, so the two can coexist.
    /// </summary>
    public static string InstanceSuffix { get; } = CreateInstanceSuffix();

    public static string PipeName { get; } = "desktop-html-runtime-command" + InstanceSuffix;

    private static string CreateInstanceSuffix()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(AppPaths.HomeVariable)))
        {
            return "";
        }

        var root = AppPaths.CreateDefault().Root.TrimEnd('\\', '/').ToUpperInvariant();
        return "-" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(root)), 0, 6);
    }
}

public sealed class RuntimeCommandRequest
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Command { get; set; } = "";
    public JsonObject? Params { get; set; }
}

public sealed class RuntimeCommandResponse
{
    public string Id { get; set; } = "";
    public bool Ok { get; set; }
    public JsonNode? Result { get; set; }
    public RuntimeCommandError? Error { get; set; }
}

public sealed record RuntimeCommandError(string Code, string Message);
