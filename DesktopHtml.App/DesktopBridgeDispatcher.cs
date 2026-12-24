using System.Buffers;
using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using DesktopHtml.App.Native;
using DesktopHtml.Core;
using DesktopHtml.Core.Backups;
using DesktopHtml.Core.Bridge;
using DesktopHtml.Core.Configuration;
using DesktopHtml.Core.Execution;
using DesktopHtml.Core.FileSystem;
using DesktopHtml.Core.Logging;
using DesktopHtml.Core.Monitors;
using DesktopHtml.Core.Network;
using DesktopHtml.Core.Serialization;
using DesktopHtml.Core.Skins;
using DesktopHtml.Core.Startup;
using DesktopHtml.Core.Storage;
using DesktopHtml.Core.SystemInfo;
using DesktopHtml.Core.Terminal;

namespace DesktopHtml.App;

/// <summary>
/// Executes the bridge calls of one page. Calls start on the UI thread in the
/// order the page made them; anything that touches the shell, the disk, or a
/// process moves off it, because that thread also keeps every window alive.
/// </summary>
internal sealed class DesktopBridgeDispatcher : IDisposable
{
    private const int SlowCallMilliseconds = 100;

    // What a skin may do while it is only being photographed. Anything else quietly does nothing.
    private static readonly HashSet<string> LookOnlyMethods =
    [
        "getRuntimeInfo", "getVersion", "getCapabilities", "getConfig", "getInstalledSkins", "getInstalledSkinDetails",
        "getMonitors", "getCurrentMonitor", "getVirtualDesktopBounds", "getWorkArea", "getStartupStatus", "log",
        "exists", "readText", "readJson", "listDirectory", "listDesktopItems", "getIcon", "watch", "unwatch",
        "storage.get", "storage.getAll", "httpFetch", "getSystemStats", "subscribeSystemStats", "unsubscribeSystemStats",
        "media.getNowPlaying", "media.subscribe", "media.unsubscribe", "getLastError"
    ];

    private readonly AppServices _services;
    private readonly AppPaths _paths;
    private readonly DesktopHtmlConfig _config;
    private readonly ResolvedSkin _activeSkin;
    private readonly IDesktopHostActions _hostActions;
    private readonly Func<MonitorSnapshot?>? _currentMonitorProvider;
    private readonly bool _lookOnly;
    private readonly MonitorService _monitorService = new();
    private readonly FileSystemService _fileSystemService = new();
    private readonly SkinStorageService _skinStorageService;
    private readonly ConfigService _configService;
    private readonly BackupService _backupService;
    private readonly LogService _logService;
    private BridgeError? _lastError;

    private readonly TerminalSessionService _terminalService;
    private readonly HttpFetchService _httpFetchService = new();
    private readonly FileSystemWatchService _watchService = new();
    private readonly SystemStatsService _statsService;
    private readonly MediaService _mediaService = new();
    private readonly List<int> _hotkeyIds = new();
    private Timer? _statsTimer;
    private bool? _lastDesktopVisible;
    private bool _disposed;

    /// <summary>Raised on any thread with a message for the page.</summary>
    public event Action<string>? OnPostMessage;

    /// <summary>Set while the page is not being drawn; periodic updates are not worth sending then.</summary>
    public bool Paused { get; set; }

    public DesktopBridgeDispatcher(
        AppServices services,
        ResolvedSkin activeSkin,
        Func<MonitorSnapshot?>? currentMonitorProvider = null,
        bool lookOnly = false)
    {
        _lookOnly = lookOnly;
        _services = services;
        _paths = services.Paths;
        _config = services.Config;
        _logService = services.Log;
        _statsService = services.Stats;
        _hostActions = services.Actions;
        _activeSkin = activeSkin;
        _currentMonitorProvider = currentMonitorProvider;
        _backupService = new BackupService(_paths, AppVersion.Current);
        _skinStorageService = new SkinStorageService(_paths, _backupService);
        _configService = new ConfigService(_paths);
        _terminalService = new TerminalSessionService(_logService);
        services.Power.PowerStatusChanged += OnPowerStatusChanged;
    }

    public void NotifyMonitorsChanged(IReadOnlyList<MonitorSnapshot> monitors) => EmitEvent(
        "monitorsChanged",
        ("currentMonitor", _currentMonitorProvider?.Invoke()),
        ("monitors", monitors));

    public void NotifyDesktopVisibility(bool visible)
    {
        if (_lastDesktopVisible != visible)
        {
            _lastDesktopVisible = visible;
            EmitEvent("desktopVisibilityChanged", ("visible", visible));
        }
    }

    /// <summary>
    /// Tears down page-scoped bridge state (terminal sessions, file watchers,
    /// stats subscriptions). Called when the page navigates away, e.g. on skin
    /// reload, so resources do not leak across page lifetimes.
    /// </summary>
    public void ResetPageState()
    {
        _terminalService.KillAll();
        _watchService.UnwatchAll();
        StopStatsTimer();
        _mediaService.Unsubscribe();
        foreach (var hotkeyId in _hotkeyIds.ToArray())
        {
            _services.Hotkeys.Unregister(hotkeyId);
        }

        _hotkeyIds.Clear();
    }

    public void Dispose()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        _services.Power.PowerStatusChanged -= OnPowerStatusChanged;
        ResetPageState();
        _terminalService.Dispose();
        _watchService.Dispose();
        _mediaService.Dispose();
    }

    private void OnPowerStatusChanged()
    {
        var battery = _statsService.GetStats().Battery;
        EmitEvent("powerStatusChanged", ("onBattery", !battery.OnAc), ("batteryPercent", battery.Percent));
    }

    private void EmitEvent(string type, params ReadOnlySpan<(string Name, object? Value)> properties)
    {
        var message = Json.Obj(properties);
        message.Insert(0, "type", type);
        OnPostMessage?.Invoke(message.ToJsonString(Json.Compact));
    }

    private void StopStatsTimer()
    {
        _statsTimer?.Dispose();
        _statsTimer = null;
    }

    public async Task<string> DispatchAsync(string requestJson, IReadOnlyList<string>? files = null)
    {
        BridgeRequest? request = null;
        try
        {
            request = Json.Deserialize<BridgeRequest>(requestJson);
            if (request is null || string.IsNullOrWhiteSpace(request.Id))
            {
                return CreateResponse("", null, new BridgeError("INVALID_REQUEST", "Bridge request is missing an id."));
            }

            var started = Stopwatch.GetTimestamp();
            var result = await ExecuteAsync(request, files ?? []).ConfigureAwait(false);
            LogSuccess(request.Method, (long)Stopwatch.GetElapsedTime(started).TotalMilliseconds);
            return CreateResponse(request.Id, result, null);
        }
        catch (Exception ex)
        {
            _lastError = new BridgeError("NATIVE_ERROR", ex.Message, Json.Obj(("type", ex.GetType().Name)));
            if (request is not null)
            {
                _ = _logService.ErrorAsync("bridge", "Bridge call failed.", Json.Obj(
                    ("skinId", _activeSkin.Manifest.Id),
                    ("method", request.Method),
                    ("error", ex.Message),
                    ("type", ex.GetType().Name)));
            }

            return CreateResponse(request?.Id ?? "", null, _lastError);
        }
    }

    // Skins make thousands of calls an hour. Ordinary ones are only worth a
    // line when debugging; slow ones always are.
    private void LogSuccess(string method, long elapsedMs)
    {
        var level = elapsedMs > SlowCallMilliseconds ? "info" : "debug";
        if (_logService.IsEnabled(level))
        {
            _ = _logService.WriteAsync(level, "bridge", level == "info" ? "Slow bridge call." : "Bridge call succeeded.", Json.Obj(
                ("skinId", _activeSkin.Manifest.Id),
                ("method", method),
                ("elapsedMs", elapsedMs)));
        }
    }

    private static string CreateResponse(string id, object? result, BridgeError? error)
    {
        var buffer = new ArrayBufferWriter<byte>(512);
        using (var writer = new Utf8JsonWriter(buffer))
        {
            writer.WriteStartObject();
            writer.WriteString("id"u8, id);
            writer.WriteBoolean("ok"u8, error is null);
            WriteValue(writer, "result"u8, result);
            WriteValue(writer, "error"u8, error);
            writer.WriteEndObject();
        }

        return Encoding.UTF8.GetString(buffer.WrittenSpan);
    }

    private static void WriteValue(Utf8JsonWriter writer, ReadOnlySpan<byte> name, object? value)
    {
        writer.WritePropertyName(name);
        switch (value)
        {
            case null:
                writer.WriteNullValue();
                break;
            case RawJson raw:
                writer.WriteRawValue(raw.Utf8.Span, skipInputValidation: true);
                break;
            case JsonNode node:
                node.WriteTo(writer, Json.Compact);
                break;
            default:
                JsonSerializer.Serialize(writer, value, Json.Compact.GetTypeInfo(value.GetType()));
                break;
        }
    }

    private Task<object?> ExecuteAsync(BridgeRequest request, IReadOnlyList<string> files)
    {
        if (_lookOnly && (!LookOnlyMethods.Contains(request.Method)
                || (request.Method == "httpFetch" && (GetOptionalString(request.Params, "method") ?? "GET").ToUpperInvariant() is not ("GET" or "HEAD"))))
        {
            return Task.FromResult<object?>(null);
        }

        return request.Method switch
        {
            "getRuntimeInfo" => Task.FromResult<object?>(new RuntimeInfo(
                AppVersion.Current,
                _paths.Root,
                _paths.ConfigFile,
                _activeSkin.Manifest.Id,
                _activeSkin.Directory,
                _config.Desktop.PlacementMode,
                Environment.GetFolderPath(Environment.SpecialFolder.Desktop),
                Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory))),
            "getVersion" => Task.FromResult<object?>(AppVersion.Current),
            "getCapabilities" => Task.FromResult<object?>(GetCapabilities()),
            "getConfig" => Task.FromResult<object?>(_config),
            "getInstalledSkins" => GetInstalledSkinsAsync(),
            "getInstalledSkinDetails" => GetInstalledSkinDetailsAsync(),
            "setConfigPatch" => SetConfigPatchAsync(request.Params),
            "getBackups" => GetBackupsAsync(),
            "createBackup" => CreateBackupAsync(request.Params),
            "restoreBackup" => RestoreBackupAsync(request.Params),
            "pruneBackups" => PruneBackupsAsync(request.Params),
            "installSkinFromFolder" => InstallSkinFromFolderAsync(request.Params),
            "activateSkin" => ActivateSkinAsync(request.Params),
            "assignMonitorSkin" => AssignMonitorSkinAsync(request.Params),
            "clearMonitorSkin" => ClearMonitorSkinAsync(request.Params),
            "configureSpanning" => ConfigureSpanningAsync(request.Params),
            "setMonitorMode" => SetMonitorModeAsync(request.Params),
            "arrangeMonitors" => ArrangeMonitorsAsync(request.Params),
            "takeSkinPreviews" => TakeSkinPreviewsAsync(request.Params),
            "copySkin" => CopySkinAsync(request.Params),
            "createSkin" => CreateSkinAsync(request.Params),
            "clearSkinStorage" => ClearSkinStorageAsync(request.Params),
            "measurePerformance" => MeasurePerformanceAsync(request.Params),
            "pickPath" => PickPathAsync(request.Params),
            "getDroppedPaths" => Task.FromResult<object?>(files.ToArray()),
            "setStartupEnabled" => SetStartupEnabledAsync(request.Params),
            "getStartupStatus" => Task.FromResult<object?>(GetStartupStatus()),
            "openSkinFolder" => OpenSkinFolderAsync(request.Params),
            "deleteSkin" => DeleteSkinAsync(request.Params),
            "reload" => HostActionAsync(_hostActions.ReloadSkinAsync),
            "reloadSkin" => HostActionAsync(GetOptionalString(request.Params, "monitorId") is { } monitorId
                ? () => _hostActions.ReloadMonitorSkinAsync(monitorId)
                : _hostActions.ReloadSkinAsync),
            "openSettings" => HostActionAsync(_hostActions.OpenSettingsAsync),
            "openLogs" => HostActionAsync(_hostActions.OpenLogsAsync),
            "exit" => HostActionAsync(_hostActions.ExitAsync),
            "getMonitors" => Task.FromResult<object?>(_monitorService.GetMonitors()),
            "getCurrentMonitor" => Task.FromResult<object?>(GetCurrentMonitor()),
            "getVirtualDesktopBounds" => Task.FromResult<object?>(_monitorService.GetVirtualDesktopBounds()),
            "getWorkArea" => Task.FromResult<object?>(GetCurrentMonitor()?.WorkArea),
            "log" => LogAsync(request.Params),
            "openPath" => ShellExecutePathAsync(GetRequiredString(request.Params, "path")),
            "openFile" => ShellExecutePathAsync(GetRequiredString(request.Params, "path")),
            "openFolder" => ShellExecutePathAsync(GetRequiredString(request.Params, "path")),
            "openUrl" => ShellExecutePathAsync(GetRequiredString(request.Params, "url")),
            "openShortcut" => ShellExecutePathAsync(GetRequiredString(request.Params, "path")),
            "revealInExplorer" => RevealInExplorerAsync(GetRequiredString(request.Params, "path")),
            "openWindowsSettings" => ShellExecutePathAsync(GetRequiredString(request.Params, "uri")),
            "shellExecute" => ShellExecuteAsync(Parse<ShellExecutionOptions>(request.Params)),
            "run" => RunAsync(Parse<RunOptions>(request.Params)),
            "runCommandLine" => RunCommandLineAsync(Parse<CommandLineOptions>(request.Params)),
            "runPowerShell" => RunPowerShellAsync(Parse<PowerShellOptions>(request.Params)),
            "runBatch" => RunBatchAsync(Parse<BatchOptions>(request.Params)),
            "exists" => Task.FromResult<object?>(_fileSystemService.Exists(GetRequiredString(request.Params, "path"))),
            "readText" => ReadTextAsync(request.Params),
            "writeText" => WriteTextAsync(request.Params),
            "writeFileBase64" => WriteFileBase64Async(request.Params),
            "readJson" => ReadJsonAsync(request.Params),
            "writeJson" => WriteJsonAsync(request.Params),
            "listDirectory" => ListDirectoryAsync(request.Params),
            "listDesktopItems" => ShellWorker.Reads.RunAsync<object?>(ListDesktopItems),
            "createDirectory" => CreateDirectoryAsync(request.Params),
            "deletePath" => DeletePathAsync(request.Params),
            "movePath" => MovePathAsync(request.Params),
            "copyPath" => CopyPathAsync(request.Params),
            "storage.get" => StorageGetAsync(request.Params),
            "storage.set" => StorageSetAsync(request.Params),
            "storage.remove" => StorageRemoveAsync(request.Params),
            "storage.clear" => StorageClearAsync(),
            "storage.getAll" => StorageGetAllAsync(),
            "clipboard.readText" => Task.FromResult<object?>(Clipboard.GetText()),
            "clipboard.writeText" => ClipboardWriteTextAsync(request.Params),
            "clipboard.saveToDirectory" => ClipboardSaveToDirectoryAsync(request.Params),
            "getLogs" => Task.FromResult<object?>(_logService.ReadLines(GetOptionalInt32(request.Params, "maxLines") ?? 200)),
            "getLastError" => Task.FromResult<object?>(_lastError),
            "httpFetch" => HttpFetchAsync(request.Params),
            "terminal.start" => StartTerminalAsync(request.Params),
            "terminal.write" => WriteTerminalAsync(request.Params),
            "terminal.resize" => ResizeTerminalAsync(request.Params),
            "getIcon" => GetIconAsync(request.Params),
            "watch" => WatchAsync(request.Params),
            "unwatch" => UnwatchAsync(request.Params),
            "getSystemStats" => Task.FromResult<object?>(_statsService.GetStats()),
            "subscribeSystemStats" => SubscribeSystemStatsAsync(request.Params),
            "unsubscribeSystemStats" => UnsubscribeSystemStatsAsync(),
            "notify" => NotifyAsync(request.Params),
            "media.getNowPlaying" => MediaGetNowPlayingAsync(request.Params),
            "media.control" => MediaControlAsync(request.Params),
            "media.subscribe" => MediaSubscribeAsync(),
            "media.unsubscribe" => MediaUnsubscribeAsync(),
            "registerHotkey" => RegisterHotkeyAsync(request.Params),
            "unregisterHotkey" => UnregisterHotkeyAsync(request.Params),
            _ => throw new InvalidOperationException($"Unknown bridge method '{request.Method}'.")
        };
    }

    private static string[] GetCapabilities() =>
    [
        "getRuntimeInfo",
        "getVersion",
        "getCapabilities",
        "getConfig",
        "getInstalledSkins",
        "getInstalledSkinDetails",
        "setConfigPatch",
        "getBackups",
        "createBackup",
        "restoreBackup",
        "pruneBackups",
        "installSkinFromFolder",
        "activateSkin",
        "assignMonitorSkin",
        "clearMonitorSkin",
        "configureSpanning",
        "setMonitorMode",
        "arrangeMonitors",
        "takeSkinPreviews",
        "copySkin",
        "createSkin",
        "clearSkinStorage",
        "measurePerformance",
        "pickPath",
        "getDroppedPaths",
        "setStartupEnabled",
        "getStartupStatus",
        "openSkinFolder",
        "deleteSkin",
        "reload",
        "reloadSkin",
        "openSettings",
        "openLogs",
        "exit",
        "getMonitors",
        "getCurrentMonitor",
        "monitorsChanged",
        "getVirtualDesktopBounds",
        "getWorkArea",
        "log",
        "openPath",
        "openFile",
        "openFolder",
        "openUrl",
        "openShortcut",
        "revealInExplorer",
        "openWindowsSettings",
        "shellExecute",
        "run",
        "runCommandLine",
        "runPowerShell",
        "runBatch",
        "exists",
        "readText",
        "writeText",
        "readJson",
        "writeJson",
        "listDirectory",
        "listDesktopItems",
        "createDirectory",
        "deletePath",
        "movePath",
        "copyPath",
        "storage.get",
        "storage.set",
        "storage.remove",
        "storage.clear",
        "storage.getAll",
        "clipboard.readText",
        "clipboard.writeText",
        "clipboard.saveToDirectory",
        "writeFileBase64",
        "getLogs",
        "getLastError",
        "httpFetch",
        "terminal.start",
        "terminal.write",
        "terminal.resize",
        "getIcon",
        "watch",
        "unwatch",
        "getSystemStats",
        "subscribeSystemStats",
        "unsubscribeSystemStats",
        "notify",
        "media.getNowPlaying",
        "media.control",
        "media.subscribe",
        "media.unsubscribe",
        "registerHotkey",
        "unregisterHotkey"
    ];

    private object ListDesktopItems()
    {
        var desktopPath = Environment.GetFolderPath(Environment.SpecialFolder.Desktop);
        var publicDesktopPath = Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory);
        var items = _fileSystemService.ListDesktopItems(desktopPath, publicDesktopPath);

        return Json.Obj(
            ("desktopPath", desktopPath),
            ("publicDesktopPath", publicDesktopPath),
            ("items", items));
    }

    private Task<object?> ListDirectoryAsync(JsonElement parameters)
    {
        var path = GetRequiredString(parameters, "path");
        return ShellWorker.Reads.RunAsync<object?>(() => _fileSystemService.ListDirectory(path));
    }

    private MonitorSnapshot? GetCurrentMonitor()
    {
        var currentMonitor = _currentMonitorProvider?.Invoke();
        if (currentMonitor is not null)
        {
            return currentMonitor;
        }

        var monitors = _monitorService.GetMonitors();
        return monitors.FirstOrDefault(monitor => monitor.IsPrimary) ?? monitors.FirstOrDefault();
    }

    private async Task<object?> LogAsync(JsonElement parameters)
    {
        var level = GetOptionalString(parameters, "level") ?? "info";
        var message = GetOptionalString(parameters, "message") ?? "";
        object? data = parameters.TryGetProperty("data", out var element) && element.ValueKind is not (JsonValueKind.Null or JsonValueKind.Undefined)
            ? JsonNode.Parse(element.GetRawText())
            : null;
        await _logService.WriteAsync(level, "skin", message, data).ConfigureAwait(false);
        return null;
    }

    private async Task<object?> SetConfigPatchAsync(JsonElement parameters)
    {
        var patch = parameters.TryGetProperty("patch", out var patchElement)
            ? Json.Deserialize<JsonObject>(patchElement)
            : null;

        if (patch is null)
        {
            throw new InvalidOperationException("setConfigPatch requires a patch object.");
        }

        var patched = ConfigPatchService.ApplyPatch(_config, patch);
        await SaveConfigWithBackupAsync(patched, "bridge-config-patch").ConfigureAwait(false);
        patched.CopyTo(_config);
        await _hostActions.RefreshHostWindowsAsync().ConfigureAwait(false);

        return _config;
    }

    private async Task<object?> GetInstalledSkinsAsync()
    {
        return await new SkinStore(_paths).ListInstalledAsync().ConfigureAwait(false);
    }

    private async Task<object?> GetBackupsAsync() =>
        await _backupService.ListAsync().ConfigureAwait(false);

    private async Task<object?> CreateBackupAsync(JsonElement parameters)
    {
        var kind = GetRequiredString(parameters, "kind");
        var skinId = GetOptionalString(parameters, "skinId");
        var reason = GetOptionalString(parameters, "reason") ?? "manual";
        return await _backupService.CreateBackupAsync(kind, reason, skinId).ConfigureAwait(false);
    }

    private async Task<object?> RestoreBackupAsync(JsonElement parameters)
    {
        var result = await _backupService.RestoreAsync(GetRequiredString(parameters, "id")).ConfigureAwait(false);
        if (string.Equals(result.Restored.Kind, BackupKinds.Config, StringComparison.OrdinalIgnoreCase))
        {
            var restoredConfig = await _configService.LoadOrCreateAsync().ConfigureAwait(false);
            restoredConfig.CopyTo(_config);
            await _hostActions.RefreshHostWindowsAsync().ConfigureAwait(false);
        }
        else if (string.Equals(result.Restored.Kind, BackupKinds.Skin, StringComparison.OrdinalIgnoreCase))
        {
            await _hostActions.RefreshHostWindowsAsync().ConfigureAwait(false);
        }

        return result;
    }

    private async Task<object?> PruneBackupsAsync(JsonElement parameters)
    {
        var keep = GetOptionalInt32(parameters, "keep")
            ?? throw new InvalidOperationException("pruneBackups requires a keep number.");
        return await _backupService.PruneAsync(keep).ConfigureAwait(false);
    }

    private async Task<object?> GetInstalledSkinDetailsAsync()
    {
        var validator = new SkinValidator();
        var previews = new SkinPreviewStore(_paths);
        var skins = new List<JsonObject>();
        foreach (var directory in Directory.EnumerateDirectories(_paths.SkinsDirectory))
        {
            var result = await validator.ValidateAsync(directory).ConfigureAwait(false);
            var id = Path.GetFileName(directory);
            var details = result is { IsValid: true, Manifest: { } manifest }
                ? Json.ToNode(manifest)!.AsObject()
                // A skin broken by an edit still takes up a folder; say what is wrong with it.
                : Json.Obj(
                    ("id", id),
                    ("name", string.IsNullOrWhiteSpace(result.Manifest?.Name) ? id : result.Manifest.Name),
                    ("version", result.Manifest?.Version ?? ""),
                    ("problem", string.Join("; ", result.Errors)));
            details["skinPath"] = directory;
            details["storageBytes"] = GetDirectoryBytes(Path.Combine(_paths.StorageDirectory, id));
            details["sizeBytes"] = GetDirectoryBytes(directory);
            details["previews"] = previews.Describe(id, directory);
            skins.Add(details);
        }

        return new JsonArray(skins
            .OrderBy(skin => skin["name"]!.GetValue<string>(), StringComparer.OrdinalIgnoreCase)
            .ToArray<JsonNode?>());
    }

    private static long GetDirectoryBytes(string directory)
    {
        try
        {
            if (!Directory.Exists(directory))
            {
                return 0;
            }

            return Directory.EnumerateFiles(directory, "*", SearchOption.AllDirectories)
                .Sum(file => new FileInfo(file).Length);
        }
        catch
        {
            return 0;
        }
    }

    private async Task<object?> InstallSkinFromFolderAsync(JsonElement parameters)
    {
        var path = GetRequiredString(parameters, "path");
        var overwrite = GetOptionalBool(parameters, "overwrite") ?? false;
        var skinStore = new SkinStore(_paths, backupService: _backupService);
        var manifest = await skinStore.InstallAsync(path, overwrite).ConfigureAwait(false);

        return Json.Obj(
            ("installed", true),
            ("id", manifest.Id),
            ("name", manifest.Name),
            ("version", manifest.Version),
            ("skinPath", skinStore.GetSkinDirectory(manifest.Id)),
            ("warning", "desktop.html skins are full-trust local programs. Only install skins from sources you trust."));
    }

    private async Task<object?> ActivateSkinAsync(JsonElement parameters)
    {
        var config = await LoadConfigForMutationAsync().ConfigureAwait(false);
        await new SkinStore(_paths)
            .ActivateAsync(config, GetRequiredString(parameters, "skinId"), GetOptionalString(parameters, "entry"))
            .ConfigureAwait(false);
        return await SaveAndRefreshAsync(config, "skin-activate").ConfigureAwait(false);
    }

    private async Task<object?> AssignMonitorSkinAsync(JsonElement parameters)
    {
        var config = await LoadConfigForMutationAsync().ConfigureAwait(false);
        await new SkinStore(_paths)
            .AssignMonitorAsync(
                config,
                GetRequiredString(parameters, "monitorId"),
                GetRequiredString(parameters, "skinId"),
                GetOptionalString(parameters, "entry"))
            .ConfigureAwait(false);
        return await SaveAndRefreshAsync(config, "monitor-assign").ConfigureAwait(false);
    }

    private async Task<object?> ClearMonitorSkinAsync(JsonElement parameters)
    {
        var config = await LoadConfigForMutationAsync().ConfigureAwait(false);
        new SkinStore(_paths).ClearMonitorAssignment(config, GetRequiredString(parameters, "monitorId"));
        return await SaveAndRefreshAsync(config, "monitor-clear").ConfigureAwait(false);
    }

    private async Task<object?> ConfigureSpanningAsync(JsonElement parameters)
    {
        var config = await LoadConfigForMutationAsync().ConfigureAwait(false);
        await new SkinStore(_paths)
            .AssignSpanningAsync(
                config,
                GetRequiredString(parameters, "skinId"),
                GetOptionalString(parameters, "entry"),
                GetStringArray(parameters, "monitors"))
            .ConfigureAwait(false);
        return await SaveAndRefreshAsync(config, "monitor-span").ConfigureAwait(false);
    }

    private async Task<object?> SetMonitorModeAsync(JsonElement parameters)
    {
        var config = await LoadConfigForMutationAsync().ConfigureAwait(false);
        new SkinStore(_paths).SetActiveMode(config, GetRequiredString(parameters, "mode"));
        return await SaveAndRefreshAsync(config, "monitor-mode").ConfigureAwait(false);
    }

    private async Task<object?> ArrangeMonitorsAsync(JsonElement parameters)
    {
        var monitors = Json.Deserialize<Dictionary<string, MonitorSkinAssignment>>(parameters.GetProperty("monitors"))
            ?? throw new InvalidOperationException("arrangeMonitors requires a monitors object.");
        var config = await LoadConfigForMutationAsync().ConfigureAwait(false);
        var primary = _monitorService.GetMonitors().FirstOrDefault(monitor => monitor.IsPrimary);
        await new SkinStore(_paths).ArrangeAsync(config, monitors, primary?.Id).ConfigureAwait(false);
        return await SaveAndRefreshAsync(config, "monitor-arrange").ConfigureAwait(false);
    }

    private async Task<object?> TakeSkinPreviewsAsync(JsonElement parameters)
    {
        await _hostActions.TakePreviewsAsync(GetOptionalString(parameters, "skinId")).ConfigureAwait(false);
        return null;
    }

    private async Task<object?> CopySkinAsync(JsonElement parameters)
    {
        var store = new SkinStore(_paths);
        var source = await store.ResolveAsync(GetRequiredString(parameters, "skinId"), null).ConfigureAwait(false);
        var id = GetRequiredString(parameters, "id").Trim().ToLowerInvariant();
        return await new SkinScaffoldService()
            .CopyAsync(source.Directory, id, GetOptionalString(parameters, "name"), store.GetSkinDirectory(id))
            .ConfigureAwait(false);
    }

    private async Task<object?> CreateSkinAsync(JsonElement parameters)
    {
        var id = GetRequiredString(parameters, "id").Trim().ToLowerInvariant();
        return await new SkinScaffoldService()
            .ScaffoldAsync(id, new SkinStore(_paths).GetSkinDirectory(id), GetOptionalString(parameters, "template") ?? "blank")
            .ConfigureAwait(false);
    }

    private async Task<object?> ClearSkinStorageAsync(JsonElement parameters)
    {
        await _skinStorageService.ClearAsync(GetRequiredString(parameters, "skinId")).ConfigureAwait(false);
        return null;
    }

    private async Task<object?> MeasurePerformanceAsync(JsonElement parameters)
    {
        var seconds = Math.Clamp(GetOptionalInt32(parameters, "seconds") ?? 2, 1, 30);
        return await _hostActions.MeasureAsync(TimeSpan.FromSeconds(seconds)).ConfigureAwait(false);
    }

    private static async Task<object?> PickPathAsync(JsonElement parameters)
    {
        var owner = Win32.GetForegroundWindow();
        _ = Win32.GetWindowThreadProcessId(owner, out var process);
        return await FilePicker.PickAsync(
            process == Environment.ProcessId ? owner : 0,
            folder: GetOptionalString(parameters, "kind") != "file",
            GetOptionalString(parameters, "title"),
            GetOptionalString(parameters, "extension")).ConfigureAwait(false);
    }

    private static object GetStartupStatus()
    {
        var startupService = new StartupService();
        var registered = startupService.IsRegistered();
        var disabledByWindows = registered && startupService.IsDisabledByWindows();
        return Json.Obj(("enabled", registered && !disabledByWindows), ("disabledByWindows", disabledByWindows));
    }

    private async Task<object?> SetStartupEnabledAsync(JsonElement parameters)
    {
        var enabled = GetOptionalBool(parameters, "enabled")
            ?? throw new InvalidOperationException("setStartupEnabled requires an enabled boolean.");

        var startupService = new StartupService();
        if (enabled)
        {
            startupService.Enable(Program.ExecutablePath, clearWindowsDisable: true);
        }
        else
        {
            startupService.Disable();
        }

        var config = await LoadConfigForMutationAsync().ConfigureAwait(false);
        config.App.StartWithWindows = enabled;
        await SaveConfigWithBackupAsync(config, "startup-toggle").ConfigureAwait(false);
        config.CopyTo(_config);
        return Json.Obj(("enabled", enabled));
    }

    private Task<object?> OpenSkinFolderAsync(JsonElement parameters)
    {
        var skinId = GetRequiredString(parameters, "skinId");
        return ShellExecutePathAsync(new SkinStore(_paths).GetSkinDirectory(skinId));
    }

    private async Task<object?> DeleteSkinAsync(JsonElement parameters)
    {
        var skinId = GetRequiredString(parameters, "skinId");
        var config = await LoadConfigForMutationAsync().ConfigureAwait(false);
        var store = new SkinStore(_paths);
        var released = store.ReleaseLeftovers(config, skinId, _monitorService.GetMonitors().Select(monitor => monitor.Id));
        store.Delete(
            config,
            skinId,
            onWarning: message => _ = _logService.WarningAsync("skins", message));
        if (released)
        {
            await SaveAndRefreshAsync(config, "skin-delete").ConfigureAwait(false);
        }

        return null;
    }

    private static async Task<object?> HostActionAsync(Func<Task> action)
    {
        await action().ConfigureAwait(false);
        return null;
    }

    private async Task<DesktopHtmlConfig> LoadConfigForMutationAsync() =>
        await _configService.LoadOrCreateAsync().ConfigureAwait(false);

    private async Task<DesktopHtmlConfig> SaveAndRefreshAsync(DesktopHtmlConfig config, string backupReason)
    {
        await SaveConfigWithBackupAsync(config, backupReason).ConfigureAwait(false);
        config.CopyTo(_config);
        await _hostActions.RefreshHostWindowsAsync().ConfigureAwait(false);
        return _config;
    }

    private async Task SaveConfigWithBackupAsync(DesktopHtmlConfig config, string reason)
    {
        if (File.Exists(_paths.ConfigFile))
        {
            await _backupService.CreateConfigBackupAsync(reason).ConfigureAwait(false);
        }

        await _configService.SaveAsync(config).ConfigureAwait(false);
    }

    private Task<object?> ShellExecutePathAsync(string path)
    {
        return ShellExecuteAsync(new ShellExecutionOptions { File = path });
    }

    private static Task<object?> RevealInExplorerAsync(string path)
    {
        return StartRawProcessAsync(
            "explorer.exe",
            [$"/select,{path}"],
            null,
            waitForExit: false,
            captureOutput: false);
    }

    private static Task<object?> ShellExecuteAsync(ShellExecutionOptions options)
    {
        if (string.IsNullOrWhiteSpace(options.File))
        {
            throw new InvalidOperationException("shellExecute requires a file value.");
        }

        // Launching can wait on a security prompt, a sleeping disk, or a network share.
        return Task.Run(() => ShellExecuteCoreAsync(options));
    }

    private static async Task<object?> ShellExecuteCoreAsync(ShellExecutionOptions options)
    {
        using var process = new Process();
        process.StartInfo = new ProcessStartInfo
        {
            FileName = options.File,
            WorkingDirectory = options.WorkingDirectory ?? "",
            Verb = options.Verb ?? "",
            UseShellExecute = true,
            WindowStyle = ToProcessWindowStyle(options.ShowWindow)
        };

        foreach (var arg in options.Args)
        {
            process.StartInfo.ArgumentList.Add(arg);
        }

        process.Start();

        int? exitCode = null;
        if (options.WaitForExit)
        {
            await process.WaitForExitAsync().ConfigureAwait(false);
            exitCode = process.ExitCode;
        }

        int? processId;
        try
        {
            processId = process.Id;
        }
        catch (InvalidOperationException)
        {
            processId = null;
        }

        return new ShellExecutionResult(processId, exitCode);
    }

    private async Task<object?> ReadTextAsync(JsonElement parameters) =>
        await _fileSystemService.ReadTextAsync(GetRequiredString(parameters, "path")).ConfigureAwait(false);

    private async Task<object?> WriteTextAsync(JsonElement parameters)
    {
        await _fileSystemService.WriteTextAsync(
                GetRequiredString(parameters, "path"),
                GetOptionalString(parameters, "content") ?? "")
            .ConfigureAwait(false);
        return null;
    }

    private async Task<object?> ReadJsonAsync(JsonElement parameters) =>
        await _fileSystemService.ReadJsonAsync(GetRequiredString(parameters, "path")).ConfigureAwait(false);

    private async Task<object?> WriteJsonAsync(JsonElement parameters)
    {
        await _fileSystemService.WriteJsonAsync(
                GetRequiredString(parameters, "path"),
                Json.Deserialize<JsonNode>(parameters.GetProperty("value")))
            .ConfigureAwait(false);
        return null;
    }

    private Task<object?> CreateDirectoryAsync(JsonElement parameters)
    {
        var path = GetRequiredString(parameters, "path");
        return ChangeFilesAsync(() => _fileSystemService.CreateDirectory(path));
    }

    private static Task<object?> ChangeFilesAsync(Action change) => ShellWorker.Writes.RunAsync<object?>(() =>
    {
        change();
        return null;
    });

    private Task<object?> DeletePathAsync(JsonElement parameters)
    {
        var options = parameters.TryGetProperty("options", out var optionsElement)
            ? Json.Deserialize<DeletePathOptions>(optionsElement)
            : null;
        var path = GetRequiredString(parameters, "path");
        return ChangeFilesAsync(() => _fileSystemService.DeletePath(path, options));
    }

    private Task<object?> MovePathAsync(JsonElement parameters)
    {
        var source = GetRequiredString(parameters, "source");
        var destination = GetRequiredString(parameters, "destination");
        return ChangeFilesAsync(() => _fileSystemService.MovePath(source, destination));
    }

    private Task<object?> CopyPathAsync(JsonElement parameters)
    {
        var source = GetRequiredString(parameters, "source");
        var destination = GetRequiredString(parameters, "destination");
        return ChangeFilesAsync(() => _fileSystemService.CopyPath(source, destination));
    }

    private async Task<object?> StorageGetAsync(JsonElement parameters) =>
        await _skinStorageService.GetRawAsync(_activeSkin.Manifest.Id, GetRequiredString(parameters, "key"))
            .ConfigureAwait(false);

    private async Task<object?> StorageSetAsync(JsonElement parameters)
    {
        await _skinStorageService.SetAsync(
                _activeSkin.Manifest.Id,
                GetRequiredString(parameters, "key"),
                Json.Deserialize<JsonNode>(parameters.GetProperty("value")))
            .ConfigureAwait(false);
        return null;
    }

    private async Task<object?> StorageRemoveAsync(JsonElement parameters)
    {
        await _skinStorageService.RemoveAsync(_activeSkin.Manifest.Id, GetRequiredString(parameters, "key"))
            .ConfigureAwait(false);
        return null;
    }

    private async Task<object?> StorageClearAsync()
    {
        await _skinStorageService.ClearAsync(_activeSkin.Manifest.Id).ConfigureAwait(false);
        return null;
    }

    private async Task<object?> StorageGetAllAsync() =>
        await _skinStorageService.GetAllAsync(_activeSkin.Manifest.Id).ConfigureAwait(false);

    private static Task<object?> ClipboardWriteTextAsync(JsonElement parameters)
    {
        Clipboard.SetText(GetOptionalString(parameters, "text") ?? "");
        return Task.FromResult<object?>(null);
    }

    private async Task<object?> WriteFileBase64Async(JsonElement parameters)
    {
        var path = GetRequiredString(parameters, "path");
        var dataBase64 = GetRequiredString(parameters, "dataBase64");
        var unique = GetOptionalBool(parameters, "unique") ?? false;
        var bytes = Convert.FromBase64String(dataBase64);
        var savedPath = await _fileSystemService.WriteBytesAsync(path, bytes, unique).ConfigureAwait(false);
        return Json.Obj(("path", savedPath));
    }

    private Task<object?> ClipboardSaveToDirectoryAsync(JsonElement parameters)
    {
        var directory = GetRequiredString(parameters, "directory");
        // The clipboard belongs to the UI thread; only the copying moves off it.
        var files = Clipboard.GetFiles();
        var image = files.Count == 0 ? Clipboard.GetImage() : null;
        return ShellWorker.Writes.RunAsync<object?>(() =>
        {
            Directory.CreateDirectory(directory);
            var savedPaths = new List<string>();
            foreach (var source in files)
            {
                var name = Path.GetFileName(source.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar));
                var destination = FileSystemService.GetUniquePath(Path.Combine(directory, name));
                _fileSystemService.CopyPath(source, destination);
                savedPaths.Add(destination);
            }

            if (image is not null)
            {
                var destination = FileSystemService.GetUniquePath(
                    Path.Combine(directory, $"Pasted {DateTime.Now:yyyy-MM-dd HH.mm.ss}.png"));
                File.WriteAllBytes(destination, image);
                savedPaths.Add(destination);
            }

            return Json.Obj(("savedPaths", savedPaths));
        });
    }

    private static Task<object?> RunAsync(RunOptions options)
    {
        if (string.IsNullOrWhiteSpace(options.Command))
        {
            throw new InvalidOperationException("run requires a command value.");
        }

        return StartRawProcessAsync(
            options.Command,
            options.Args,
            options.WorkingDirectory,
            options.WaitForExit,
            options.CaptureOutput);
    }

    private static Task<object?> RunCommandLineAsync(CommandLineOptions options)
    {
        if (string.IsNullOrWhiteSpace(options.CommandLine))
        {
            throw new InvalidOperationException("runCommandLine requires a commandLine value.");
        }

        return StartRawProcessAsync(
            "cmd.exe",
            ["/d", "/s", "/c", options.CommandLine],
            options.WorkingDirectory,
            options.WaitForExit,
            options.CaptureOutput);
    }

    private static Task<object?> RunPowerShellAsync(PowerShellOptions options)
    {
        if (string.IsNullOrWhiteSpace(options.ScriptOrFile))
        {
            throw new InvalidOperationException("runPowerShell requires a scriptOrFile value.");
        }

        var args = File.Exists(options.ScriptOrFile)
            ? new List<string> { "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", options.ScriptOrFile }
            : new List<string> { "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", options.ScriptOrFile };

        return StartRawProcessAsync(
            "powershell.exe",
            args,
            options.WorkingDirectory,
            options.WaitForExit,
            options.CaptureOutput);
    }

    private static Task<object?> RunBatchAsync(BatchOptions options)
    {
        if (string.IsNullOrWhiteSpace(options.ScriptOrFile))
        {
            throw new InvalidOperationException("runBatch requires a scriptOrFile value.");
        }

        return StartRawProcessAsync(
            "cmd.exe",
            ["/d", "/s", "/c", options.ScriptOrFile],
            options.WorkingDirectory,
            options.WaitForExit,
            options.CaptureOutput);
    }

    private static Task<object?> StartRawProcessAsync(
        string fileName,
        IReadOnlyList<string> args,
        string? workingDirectory,
        bool waitForExit,
        bool captureOutput) =>
        Task.Run(() => StartRawProcessCoreAsync(fileName, args, workingDirectory, waitForExit, captureOutput));

    private static async Task<object?> StartRawProcessCoreAsync(
        string fileName,
        IReadOnlyList<string> args,
        string? workingDirectory,
        bool waitForExit,
        bool captureOutput)
    {
        using var process = new Process();
        process.StartInfo = new ProcessStartInfo
        {
            FileName = fileName,
            WorkingDirectory = workingDirectory ?? "",
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = captureOutput,
            RedirectStandardError = captureOutput
        };

        foreach (var arg in args)
        {
            process.StartInfo.ArgumentList.Add(arg);
        }

        process.Start();

        if (!waitForExit)
        {
            return new RunResult(process.Id, null, null, null);
        }

        Task<string>? standardOutputTask = null;
        Task<string>? standardErrorTask = null;

        if (captureOutput)
        {
            standardOutputTask = process.StandardOutput.ReadToEndAsync();
            standardErrorTask = process.StandardError.ReadToEndAsync();
        }

        await process.WaitForExitAsync().ConfigureAwait(false);

        return new RunResult(
            process.Id,
            process.ExitCode,
            standardOutputTask is null ? null : await standardOutputTask.ConfigureAwait(false),
            standardErrorTask is null ? null : await standardErrorTask.ConfigureAwait(false));
    }

    private static ProcessWindowStyle ToProcessWindowStyle(string? showWindow)
    {
        return showWindow?.ToLowerInvariant() switch
        {
            "hidden" => ProcessWindowStyle.Hidden,
            "minimized" => ProcessWindowStyle.Minimized,
            "maximized" => ProcessWindowStyle.Maximized,
            _ => ProcessWindowStyle.Normal
        };
    }

    private static T Parse<T>(JsonElement element)
    {
        return Json.Deserialize<T>(element)
            ?? throw new InvalidOperationException($"Could not parse bridge parameters as {typeof(T).Name}.");
    }

    private static string GetRequiredString(JsonElement element, string propertyName)
    {
        return GetOptionalString(element, propertyName)
            ?? throw new InvalidOperationException($"Missing required parameter '{propertyName}'.");
    }

    private static string? GetOptionalString(JsonElement element, string propertyName)
    {
        return element.TryGetProperty(propertyName, out var property) && property.ValueKind == JsonValueKind.String
            ? property.GetString()
            : null;
    }

    private static int? GetOptionalInt32(JsonElement element, string propertyName)
    {
        return element.TryGetProperty(propertyName, out var property) && property.ValueKind == JsonValueKind.Number
            ? property.GetInt32()
            : null;
    }

    private static bool? GetOptionalBool(JsonElement element, string propertyName)
    {
        return element.TryGetProperty(propertyName, out var property) && property.ValueKind is JsonValueKind.True or JsonValueKind.False
            ? property.GetBoolean()
            : null;
    }

    private static string[] GetStringArray(JsonElement element, string propertyName)
    {
        if (!element.TryGetProperty(propertyName, out var property)
            || property.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
        {
            return [];
        }

        if (property.ValueKind != JsonValueKind.Array)
        {
            throw new InvalidOperationException($"Parameter '{propertyName}' must be an array.");
        }

        return property
            .EnumerateArray()
            .Where(item => item.ValueKind == JsonValueKind.String)
            .Select(item => item.GetString())
            .Where(value => !string.IsNullOrWhiteSpace(value))
            .Cast<string>()
            .ToArray();
    }

    private async Task<object?> HttpFetchAsync(JsonElement parameters)
    {
        var options = new HttpFetchOptions
        {
            Url = GetRequiredString(parameters, "url"),
            Method = GetOptionalString(parameters, "method") ?? "GET",
            Body = GetOptionalString(parameters, "body"),
            AsBase64 = GetOptionalBool(parameters, "asBase64") ?? false
        };

        if (parameters.TryGetProperty("headers", out var headersProp) && headersProp.ValueKind == JsonValueKind.Object)
        {
            options.Headers = Json.Deserialize<Dictionary<string, string>>(headersProp);
        }

        if (GetOptionalInt32(parameters, "timeoutMs") is { } timeoutMs)
        {
            options.TimeoutMs = timeoutMs;
        }

        if (GetOptionalInt32(parameters, "maxResponseBytes") is { } maxBytes)
        {
            options.MaxResponseBytes = maxBytes;
        }

        return await _httpFetchService.FetchAsync(options).ConfigureAwait(false);
    }

    private Task<object?> StartTerminalAsync(JsonElement parameters)
    {
        var options = new TerminalStartOptions
        {
            SessionId = GetOptionalString(parameters, "sessionId"),
            Command = GetOptionalString(parameters, "command") ?? "wsl.exe",
            Args = GetStringArray(parameters, "args"),
            WorkingDirectory = GetOptionalString(parameters, "workingDirectory"),
            Pty = GetOptionalBool(parameters, "pty") ?? false,
            Cols = GetOptionalInt32(parameters, "cols") ?? 80,
            Rows = GetOptionalInt32(parameters, "rows") ?? 24
        };

        var sessionId = _terminalService.Start(
            options,
            (id, text) => EmitEvent("terminalOutput", ("sessionId", id), ("text", text)),
            (id, exitCode) => EmitEvent("terminalExit", ("sessionId", id), ("exitCode", exitCode)));

        return Task.FromResult<object?>(Json.Obj(("sessionId", sessionId)));
    }

    private Task<object?> WriteTerminalAsync(JsonElement parameters)
    {
        _terminalService.Write(
            GetRequiredString(parameters, "sessionId"),
            GetOptionalString(parameters, "text") ?? "");
        return Task.FromResult<object?>(null);
    }

    private Task<object?> ResizeTerminalAsync(JsonElement parameters)
    {
        var resized = _terminalService.Resize(
            GetRequiredString(parameters, "sessionId"),
            GetOptionalInt32(parameters, "cols") ?? 80,
            GetOptionalInt32(parameters, "rows") ?? 24);
        return Task.FromResult<object?>(Json.Obj(("resized", resized)));
    }

    private static Task<object?> GetIconAsync(JsonElement parameters)
    {
        var path = GetRequiredString(parameters, "path");
        var size = GetOptionalString(parameters, "size")
            ?? ((GetOptionalBool(parameters, "small") ?? false) ? "small" : "large");

        return ShellWorker.Reads.RunAsync<object?>(() =>
        {
            try
            {
                return IconService.GetIconDataUrl(path, size);
            }
            catch (Exception)
            {
                return null;
            }
        });
    }

    private Task<object?> WatchAsync(JsonElement parameters)
    {
        var watchId = _watchService.Watch(
            GetOptionalString(parameters, "watchId"),
            GetRequiredString(parameters, "path"),
            GetOptionalBool(parameters, "recursive") ?? false,
            (id, changes) => EmitEvent("fileSystemChanged", ("watchId", id), ("changes", changes)));

        return Task.FromResult<object?>(Json.Obj(("watchId", watchId)));
    }

    private Task<object?> UnwatchAsync(JsonElement parameters)
    {
        var removed = _watchService.Unwatch(GetRequiredString(parameters, "watchId"));
        return Task.FromResult<object?>(Json.Obj(("removed", removed)));
    }

    private Task<object?> SubscribeSystemStatsAsync(JsonElement parameters)
    {
        // One subscription per page; resubscribing replaces the old timer. The
        // host enforces a floor so skins cannot poll faster than once a second.
        var intervalMs = Math.Clamp(GetOptionalInt32(parameters, "intervalMs") ?? 2000, 1000, 3600_000);

        StopStatsTimer();
        _statsTimer = new Timer(
            _ =>
            {
                if (!Paused)
                {
                    EmitEvent("systemStats", ("stats", _statsService.GetStats()));
                }
            },
            null,
            0,
            intervalMs);

        return Task.FromResult<object?>(Json.Obj(("intervalMs", intervalMs)));
    }

    private Task<object?> UnsubscribeSystemStatsAsync()
    {
        StopStatsTimer();
        return Task.FromResult<object?>(null);
    }

    private Task<object?> NotifyAsync(JsonElement parameters)
    {
        _hostActions.ShowNotification(
            GetRequiredString(parameters, "title"),
            GetOptionalString(parameters, "message") ?? "");
        return Task.FromResult<object?>(null);
    }

    private async Task<object?> MediaGetNowPlayingAsync(JsonElement parameters) =>
        await _mediaService.GetNowPlayingAsync(GetOptionalBool(parameters, "thumbnail") ?? false)
            .ConfigureAwait(false);

    private async Task<object?> MediaControlAsync(JsonElement parameters) =>
        Json.Obj(("handled", await _mediaService.ControlAsync(GetRequiredString(parameters, "action")).ConfigureAwait(false)));

    private async Task<object?> MediaSubscribeAsync()
    {
        await _mediaService.SubscribeAsync(() => _ = EmitMediaChangedAsync()).ConfigureAwait(false);
        return null;
    }

    private Task<object?> MediaUnsubscribeAsync()
    {
        _mediaService.Unsubscribe();
        return Task.FromResult<object?>(null);
    }

    private async Task EmitMediaChangedAsync()
    {
        try
        {
            var nowPlaying = await _mediaService.GetNowPlayingAsync(includeThumbnail: false).ConfigureAwait(false);
            EmitEvent("mediaChanged", ("nowPlaying", nowPlaying));
        }
        catch
        {
        }
    }

    private Task<object?> RegisterHotkeyAsync(JsonElement parameters)
    {
        var key = GetRequiredString(parameters, "key");
        var modifiers = GetStringArray(parameters, "modifiers");

        // The id is only known after registration; box it so the callback can
        // report the right id.
        var idBox = new int[1];
        var hotkeyId = _services.Hotkeys.Register(modifiers, key,
            () => EmitEvent("hotkeyPressed", ("hotkeyId", idBox[0])));
        idBox[0] = hotkeyId;
        _hotkeyIds.Add(hotkeyId);
        return Task.FromResult<object?>(Json.Obj(("hotkeyId", hotkeyId)));
    }

    private Task<object?> UnregisterHotkeyAsync(JsonElement parameters)
    {
        var hotkeyId = GetOptionalInt32(parameters, "hotkeyId")
            ?? throw new InvalidOperationException("unregisterHotkey requires a hotkeyId value.");
        _hotkeyIds.Remove(hotkeyId);
        var removed = _services.Hotkeys.Unregister(hotkeyId);
        return Task.FromResult<object?>(Json.Obj(("removed", removed)));
    }
}
