using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;
using DesktopHtml.Core.Backups;
using DesktopHtml.Core.Bridge;
using DesktopHtml.Core.Configuration;
using DesktopHtml.Core.Execution;
using DesktopHtml.Core.FileSystem;
using DesktopHtml.Core.Ipc;
using DesktopHtml.Core.Monitors;
using DesktopHtml.Core.Network;
using DesktopHtml.Core.Placement;
using DesktopHtml.Core.Skins;
using DesktopHtml.Core.SystemInfo;

namespace DesktopHtml.Core.Serialization;

/// <summary>
/// The one place JSON is configured. Everything goes through source-generated
/// metadata: the host is compiled ahead of time, where reflection-based
/// serialization (including anonymous types) does not work. A type that is
/// serialized but missing from <see cref="CoreJsonContext"/> throws
/// NotSupportedException; add it there. For ad-hoc payloads use <see cref="Obj"/>.
/// </summary>
public static class Json
{
    public static JsonSerializerOptions Compact { get; } = Create(indented: false);
    public static JsonSerializerOptions Indented { get; } = Create(indented: true);

    /// <summary>Forgiving reader for hand-written files such as skin manifests.</summary>
    public static JsonSerializerOptions Lenient { get; } = new()
    {
        PropertyNameCaseInsensitive = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
        TypeInfoResolver = CoreJsonContext.Default
    };

    private static JsonSerializerOptions Create(bool indented) => new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = indented,
        // Nothing here ends up inside HTML, so "+", "'" and accents can stay readable.
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        TypeInfoResolver = CoreJsonContext.Default
    };

    public static JsonTypeInfo<T> Info<T>(JsonSerializerOptions? options = null) =>
        (JsonTypeInfo<T>)(options ?? Compact).GetTypeInfo(typeof(T));

    /// <summary>Builds a JSON object from name/value pairs; the native-code stand-in for anonymous types.</summary>
    public static JsonObject Obj(params ReadOnlySpan<(string Name, object? Value)> properties)
    {
        var result = new JsonObject();
        foreach (var (name, value) in properties)
        {
            result[name] = ToNode(value);
        }

        return result;
    }

    public static JsonNode? ToNode(object? value) => value switch
    {
        null => null,
        JsonNode node => node.Parent is null ? node : node.DeepClone(),
        string text => JsonValue.Create(text),
        bool flag => JsonValue.Create(flag),
        int number => JsonValue.Create(number),
        long number => JsonValue.Create(number),
        double number => JsonValue.Create(number),
        RawJson raw => JsonNode.Parse(raw.Utf8.Span),
        _ => JsonSerializer.SerializeToNode(value, Compact.GetTypeInfo(value.GetType()))
    };

    public static string Serialize(object? value, bool indented = false)
    {
        var options = indented ? Indented : Compact;
        return value switch
        {
            null => "null",
            JsonNode node => node.ToJsonString(options),
            _ => JsonSerializer.Serialize(value, options.GetTypeInfo(value.GetType()))
        };
    }

    public static T? Deserialize<T>(string json) => JsonSerializer.Deserialize(json, Info<T>());

    public static T? Deserialize<T>(JsonElement element) => element.Deserialize(Info<T>());

    public static ValueTask<T?> DeserializeAsync<T>(
        Stream stream,
        CancellationToken cancellationToken = default,
        JsonSerializerOptions? options = null) =>
        JsonSerializer.DeserializeAsync(stream, Info<T>(options), cancellationToken);
}

/// <summary>Already-serialized JSON that is copied into a response without being parsed again.</summary>
public sealed record RawJson(ReadOnlyMemory<byte> Utf8);

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(string))]
[JsonSerializable(typeof(bool))]
[JsonSerializable(typeof(int))]
[JsonSerializable(typeof(long))]
[JsonSerializable(typeof(double))]
[JsonSerializable(typeof(string[]))]
[JsonSerializable(typeof(List<string>))]
[JsonSerializable(typeof(Dictionary<string, string>))]
[JsonSerializable(typeof(JsonNode))]
[JsonSerializable(typeof(JsonObject))]
[JsonSerializable(typeof(JsonArray))]
[JsonSerializable(typeof(JsonElement))]
[JsonSerializable(typeof(DesktopHtmlConfig))]
[JsonSerializable(typeof(Dictionary<string, MonitorSkinAssignment>))]
[JsonSerializable(typeof(BridgeRequest))]
[JsonSerializable(typeof(BridgeError))]
[JsonSerializable(typeof(RuntimeInfo))]
[JsonSerializable(typeof(RuntimeCommandRequest))]
[JsonSerializable(typeof(RuntimeCommandResponse))]
[JsonSerializable(typeof(ShellExecutionOptions))]
[JsonSerializable(typeof(ShellExecutionResult))]
[JsonSerializable(typeof(RunOptions))]
[JsonSerializable(typeof(CommandLineOptions))]
[JsonSerializable(typeof(PowerShellOptions))]
[JsonSerializable(typeof(BatchOptions))]
[JsonSerializable(typeof(RunResult))]
[JsonSerializable(typeof(DeletePathOptions))]
[JsonSerializable(typeof(DirectoryEntryInfo[]))]
[JsonSerializable(typeof(FileSystemChange[]))]
[JsonSerializable(typeof(MonitorSnapshot))]
[JsonSerializable(typeof(MonitorSnapshot[]))]
[JsonSerializable(typeof(DesktopRectangle))]
[JsonSerializable(typeof(HttpFetchResult))]
[JsonSerializable(typeof(SystemStats))]
[JsonSerializable(typeof(BackupManifest))]
[JsonSerializable(typeof(BackupManifest[]))]
[JsonSerializable(typeof(BackupRestoreResult))]
[JsonSerializable(typeof(BackupPruneResult))]
[JsonSerializable(typeof(BundledSkinRecord))]
[JsonSerializable(typeof(SkinManifest))]
[JsonSerializable(typeof(SkinManifest[]))]
[JsonSerializable(typeof(SkinValidationResult))]
[JsonSerializable(typeof(SkinScaffoldResult))]
[JsonSerializable(typeof(SkinDevResult))]
[JsonSerializable(typeof(PlacementDiagnostics))]
[JsonSerializable(typeof(PlacementReapplyResult))]
[JsonSerializable(typeof(PlacementApplyResult))]
[JsonSerializable(typeof(PerfReport))]
[JsonSerializable(typeof(ConsoleEntry[]))]
public sealed partial class CoreJsonContext : JsonSerializerContext;
