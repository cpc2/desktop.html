using System.Diagnostics;
using System.Text.Json.Nodes;
using DesktopHtml.App.Native;
using DesktopHtml.Core;
using DesktopHtml.Core.Backups;
using DesktopHtml.Core.Configuration;
using DesktopHtml.Core.Logging;
using DesktopHtml.Core.Monitors;
using DesktopHtml.Core.Placement;
using DesktopHtml.Core.Serialization;
using DesktopHtml.Core.Skins;
using DesktopHtml.Core.Startup;
using DesktopHtml.Core.SystemInfo;

namespace DesktopHtml.App;

/// <summary>
/// The running desktop: one skin window per monitor (or one spanning them),
/// kept in place across display, shell, and "Show desktop" changes, and kept
/// from drawing when nobody can see it.
/// </summary>
internal sealed class DesktopHost : IDesktopHostActions
{
    private static readonly TimeSpan RecoveryInterval = TimeSpan.FromSeconds(2);
    // Windows lowers its desktop up to a few dozen milliseconds after the focus has moved on.
    private static readonly TimeSpan RevealCheckInterval = TimeSpan.FromMilliseconds(15);
    private const string SpanMonitorId = "span";
    private const int RevealChecksPerFocusChange = 40;
    private static readonly TimeSpan DisplaySettleTime = TimeSpan.FromMilliseconds(600);
    private static readonly TimeSpan TrimInterval = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan CoveredGrace = TimeSpan.FromSeconds(1);

    private readonly AppPaths _paths;
    private readonly DesktopHtmlConfig _config;
    private readonly ConfigService _configService;
    private readonly LogService _log;
    private readonly AppServices _services;
    private readonly DesktopPlacementService _placement;
    private readonly DesktopVisibilityService _visibility;
    private readonly DesktopRevealService _reveal = new();
    private readonly MonitorService _monitorService = new();
    private readonly List<SkinWindow> _windows = new();
    private readonly SemaphoreSlim _previewGate = new(1, 1);
    private readonly UiTimer _recoveryTimer;
    private readonly UiTimer _pauseTimer;
    private readonly UiTimer _revealTimer;
    private readonly UiTimer _trimTimer;
    private long _allocatedAtLastTrim;
    private SettingsWindow? _settingsWindow;
    private TrayService? _tray;
    private RuntimeCommandServer? _commandServer;
    private IReadOnlyList<MonitorSnapshot> _appliedMonitors = [];
    private ShellSnapshot? _lastShellSnapshot;
    private DateTimeOffset _lastOutOfPlaceReapplyUtc = DateTimeOffset.MinValue;
    private bool _displayChangePending;
    private bool _showDesktopActive;
    // Show Desktop is still on, but something other than the desktop has focus: the taskbar, a tray flyout.
    private bool _showDesktopUnfocused;
    private int _revealChecksLeft;
    private bool _webViewFailureReported;

    public DesktopHost(AppPaths paths, DesktopHtmlConfig config, ConfigService configService, LogService log, BrowserHost browser)
    {
        _paths = paths;
        _config = config;
        _configService = configService;
        _log = log;
        _placement = new DesktopPlacementService(log);
        _services = new AppServices(paths, config, log, this, new HotkeyService(), new PowerStateService(), new SystemStatsService(), browser);
        _visibility = new DesktopVisibilityService(() => _windows.Select(window => window.TargetBounds));
        _recoveryTimer = new UiTimer(OnRecoveryTick);
        _trimTimer = new UiTimer(TrimMemory);
        _revealTimer = new UiTimer(OnRevealCheck);
        _pauseTimer = new UiTimer(() =>
        {
            _pauseTimer!.Stop();
            UpdateRendering(coveredLongEnough: true);
        });
    }

    /// <summary>Shows the desktop. Everything not needed for the first frame is left to <see cref="StartServices"/>.</summary>
    public void Start()
    {
        if (string.Equals(_config.Desktop.PlacementMode, "workerw", StringComparison.OrdinalIgnoreCase))
        {
            // Only this mode attaches to Explorer's windows and so has to wait for them at logon.
            _placement.WaitForShellReadyAsync(TimeSpan.FromSeconds(5), TimeSpan.FromMilliseconds(250)).GetAwaiter().GetResult();
        }

        if (_config.App.SafeMode)
        {
            _ = _log.InfoAsync("app", "Safe mode active; opening settings without skins.");
            _ = OpenSettingsAsync();
        }
        else
        {
            RefreshWindows();
        }

        UiThread.Post(StartServices);
    }

    public void Stop()
    {
        _recoveryTimer.Stop();
        _pauseTimer.Stop();
        _revealTimer.Stop();
        _trimTimer.Stop();
        _reveal.Dispose();
        _visibility.Dispose();
        _tray?.Dispose();
        _settingsWindow?.Destroy();
        foreach (var window in _windows.ToArray())
        {
            Close(window);
        }

        _commandServer?.Stop();
    }

    private void StartServices()
    {
        _commandServer = new RuntimeCommandServer(this, _log);
        _commandServer.Start();
        _tray = new TrayService(this, _config, _log);

        UiThread.SystemMessage += (message, _, _) =>
        {
            if (message == Win32.WmDisplayChange)
            {
                OnDisplayChanged();
            }
        };
        _reveal.ForegroundChanged += OnForegroundChanged;
        _reveal.Start();
        _visibility.Changed += OnVisibilityChanged;
        _services.Power.Changed += () => UpdateRendering();
        _services.Power.PowerStatusChanged += UpdateFrameRates;
        _lastShellSnapshot = _placement.CaptureShellSnapshot();
        _recoveryTimer.Start(RecoveryInterval);
        _trimTimer.Start(TrimInterval);
        _visibility.Refresh();
        UpdateRendering();
        UpdateFrameRates();

        _ = Task.Run(RegisterStartup);
        _ = Task.Run(CheckForAppUpdatesAsync);
    }

    private void RegisterStartup()
    {
        try
        {
            var startup = new StartupService();
            var executable = Program.ExecutablePath;
            if (_config.App.StartWithWindows && !startup.IsRegisteredFor(executable))
            {
                startup.Enable(executable);
            }
        }
        catch (Exception ex)
        {
            _ = _log.WarningAsync("app", "Could not register for startup.", Json.Obj(("error", ex.Message)));
        }
    }

    private async Task CheckForAppUpdatesAsync()
    {
        try
        {
            var updater = new UpdateService();
            if (!updater.IsInstalled)
            {
                return;
            }

            // Keep the network and disk free while the desktop is still loading.
            await Task.Delay(TimeSpan.FromSeconds(10));
            var update = await updater.CheckForUpdatesAsync();
            if (update is null)
            {
                return;
            }

            var target = update.TargetFullRelease.Version.ToString();
            _ = _log.InfoAsync("update", "Update found; downloading.", Json.Obj(("current", AppVersion.Current), ("target", target)));
            await updater.DownloadUpdatesAsync(update);
            updater.StageUpdateForRestart(update);
            await _log.InfoAsync("update", "Update downloaded; restarting to apply.", Json.Obj(("target", target)));
            UiThread.Quit(0);
        }
        catch (Exception ex)
        {
            _ = _log.WarningAsync("update", "Update check failed.", Json.Obj(("error", ex.Message), ("type", ex.GetType().Name)));
        }
    }

    // ---- Windows ----------------------------------------------------------

    private void RefreshWindows()
    {
        var monitors = _monitorService.GetMonitors();
        RefreshWindows(monitors, MonitorService.CompareLayout(_appliedMonitors, monitors));
    }

    private void RefreshWindows(IReadOnlyList<MonitorSnapshot> monitors, MonitorLayoutChange change)
    {
        if (_config.App.SafeMode)
        {
            foreach (var window in _windows.ToArray())
            {
                Close(window);
            }

            return;
        }

        if (change == MonitorLayoutChange.Incomplete && _windows.Count > 0)
        {
            return;
        }

        var desired = CreateWindowSpecs(monitors);
        foreach (var window in _windows.ToArray())
        {
            var match = desired.FirstOrDefault(spec =>
                spec.Monitor is not null
                && string.Equals(spec.Monitor.Id, window.MonitorId, StringComparison.OrdinalIgnoreCase)
                && string.Equals(spec.Skin.Manifest.Id, window.Skin.Manifest.Id, StringComparison.OrdinalIgnoreCase)
                && string.Equals(spec.Skin.Entry, window.Skin.Entry, StringComparison.OrdinalIgnoreCase));
            if (match is null)
            {
                Close(window);
                continue;
            }

            desired.Remove(match);
            window.ApplyMonitor(match.Monitor, _showDesktopActive);
            if (change == MonitorLayoutChange.Changed)
            {
                window.NotifyMonitorsChanged(monitors);
            }
        }

        foreach (var spec in desired)
        {
            var window = new SkinWindow(_services, spec.Skin, spec.Monitor, _placement);
            window.Minimized += OnWindowMinimized;
            _windows.Add(window);
            window.ApplyMonitor(spec.Monitor, _showDesktopActive);
            _ = window.OpenAsync();
        }

        if (change == MonitorLayoutChange.Changed)
        {
            _settingsWindow?.NotifyMonitorsChanged(monitors);
        }

        _appliedMonitors = monitors;
        _visibility.Refresh();
        UpdateRendering();
        UpdateFrameRates();
    }

    private void Close(SkinWindow window)
    {
        _windows.Remove(window);
        window.Minimized -= OnWindowMinimized;
        window.Destroy();
    }

    private List<WindowSpec> CreateWindowSpecs(IReadOnlyList<MonitorSnapshot> monitors)
    {
        var store = new SkinStore(_paths);
        if (monitors.Count > 0 && IsMode("spanning"))
        {
            var selected = monitors
                .Where(monitor => _config.Skins.Spanning.Monitors.Contains(monitor.Id, StringComparer.OrdinalIgnoreCase))
                .ToArray();
            var skin = ResolveOrFallBack(() => store.ResolveSpanningAsync(_config));
            return [new WindowSpec(skin, CreateSpanMonitor(selected.Length == 0 ? monitors : selected))];
        }

        if (monitors.Count > 0 && IsMode("per-monitor"))
        {
            return monitors
                .Where(monitor => !_config.Skins.PerMonitor.TryGetValue(monitor.Id, out var assignment) || !assignment.IsNothing)
                .Select(monitor => new WindowSpec(ResolveOrFallBack(() => store.ResolveForMonitorAsync(_config, monitor.Id)), monitor))
                .ToList();
        }

        return
        [
            new WindowSpec(
                ResolveOrFallBack(() => store.ResolveActiveSkinAsync(_config)),
                monitors.FirstOrDefault(monitor => monitor.IsPrimary) ?? monitors.FirstOrDefault())
        ];

        bool IsMode(string mode) => string.Equals(_config.Skins.ActiveMode, mode, StringComparison.OrdinalIgnoreCase);

        // A skin that was deleted or broken by an edit must not take the desktop down with it.
        ResolvedSkin ResolveOrFallBack(Func<Task<ResolvedSkin>> resolve)
        {
            try
            {
                return resolve().GetAwaiter().GetResult();
            }
            // On the very first start the bundled skins are not copied yet and run from the program's folder.
            catch (Exception) when (!Directory.EnumerateDirectories(_paths.SkinsDirectory).Any())
            {
                return new BundledSkins(_paths).ResolveFallbackAsync().GetAwaiter().GetResult();
            }
            catch (Exception ex)
            {
                _ = _log.ErrorAsync("skins", "The assigned skin could not be loaded; showing the default skin instead.", Json.Obj(("error", ex.Message)));
                UiThread.Post(() => _tray?.ShowNotification("Skin could not be loaded", ex.Message));
                return new BundledSkins(_paths).ResolveFallbackAsync().GetAwaiter().GetResult();
            }
        }
    }

    private static MonitorSnapshot CreateSpanMonitor(IReadOnlyList<MonitorSnapshot> monitors) => new(
        SpanMonitorId,
        SpanMonitorId,
        MonitorService.GetVirtualBounds(monitors),
        MonitorService.GetVirtualBounds(monitors, useWorkArea: true),
        monitors.Any(monitor => monitor.IsPrimary),
        1.0);

    // ---- Staying in place -------------------------------------------------

    private void OnDisplayChanged()
    {
        // Windows can report several intermediate layouts while switching outputs.
        _displayChangePending = true;
        _recoveryTimer.Start(DisplaySettleTime);
    }

    private void OnRecoveryTick()
    {
        var displayChanged = _displayChangePending;
        if (displayChanged)
        {
            _displayChangePending = false;
            _recoveryTimer.Start(RecoveryInterval);
        }

        // Nothing to look after while the screen is off; unlocking brings its own events.
        if (_config.App.SafeMode || (!displayChanged && (_services.Power.DisplayOff || _services.Power.Locked)))
        {
            return;
        }

        try
        {
            // A late taskbar, a primary swap or a missed notification can leave even a
            // perfectly positioned window hosting the wrong page. Compare the entire layout.
            var monitors = _monitorService.GetMonitors();
            var change = MonitorService.CompareLayout(_appliedMonitors, monitors);
            if (change == MonitorLayoutChange.Incomplete)
            {
                return;
            }

            if (displayChanged || change == MonitorLayoutChange.Changed)
            {
                RefreshWindows(monitors, change);
                _placement.RecordPlacementReapply("displaySettingsChanged", _windows.Count);
                _ = _log.InfoAsync("monitor", "Refreshed desktop hosts.", Json.Obj(("monitors", monitors)));
            }

            var shell = _placement.CaptureShellSnapshot();
            if (shell.HasChanged(_lastShellSnapshot))
            {
                _ = _log.InfoAsync("placement", "Explorer shell hierarchy changed; reapplying desktop placement.", Json.Obj(
                    ("previousSignature", _lastShellSnapshot?.Signature),
                    ("currentSignature", shell.Signature)));
                _lastShellSnapshot = shell;
                ReapplyPlacement("shellHierarchyChanged");
            }
            else
            {
                ReapplyIfOutOfPlace();
            }

            if (_showDesktopUnfocused)
            {
                EndShowDesktopIfLowered();
            }

            _visibility.Refresh();
        }
        catch (Exception ex)
        {
            _ = _log.ErrorAsync("placement", "Placement recovery failed.", Json.Obj(("error", ex.Message), ("type", ex.GetType().Name)));
        }
    }

    /// <summary>
    /// Puts host windows back on their monitor's work area when they've drifted off it (see
    /// DesktopPlacementService.IsOutOfPlace), at most every ten seconds so a window that won't move can't make
    /// this loop.
    /// </summary>
    private void ReapplyIfOutOfPlace()
    {
        // while "show desktop" placement is up, the reveal monitor owns placement and puts it back itself
        if (_showDesktopActive || DateTimeOffset.UtcNow - _lastOutOfPlaceReapplyUtc < TimeSpan.FromSeconds(10))
        {
            return;
        }

        // a minimized host reports a parked rect (-32000); the minimize handler deals with that, not this
        var drifted = _windows
            .Where(window => !Win32.IsIconic(window.Handle) && _placement.IsOutOfPlace(window, _config))
            .ToArray();
        if (drifted.Length == 0)
        {
            return;
        }

        _lastOutOfPlaceReapplyUtc = DateTimeOffset.UtcNow;
        _ = _log.InfoAsync("placement", "Host window no longer matches its monitor's work area; reapplying desktop placement.", Json.Obj(
            ("monitors", drifted.Select(window => window.MonitorId ?? "").ToArray())));
        ReapplyPlacement("workAreaChanged");
    }

    private PlacementReapplyResult ReapplyPlacement(string reason)
    {
        foreach (var window in _windows)
        {
            if (_showDesktopActive)
            {
                RaiseForShowDesktop(window);
            }
            else
            {
                window.ApplyPlacement();
            }
        }

        return _placement.RecordPlacementReapply(reason, _windows.Count);
    }

    private void OnForegroundChanged(nint window, bool isDesktop)
    {
        if (isDesktop)
        {
            _revealTimer.Stop();
            ApplyShowDesktop("foreground");
        }
        else if (_showDesktopActive && _windows.All(host => host.Handle != window) && !EndShowDesktopIfLowered())
        {
            _showDesktopUnfocused = true;
            foreach (var host in _windows)
            {
                _placement.PlaceJustAboveDesktop(host);
            }

            _revealChecksLeft = RevealChecksPerFocusChange;
            _revealTimer.Start(RevealCheckInterval);
        }
    }

    private void OnRevealCheck()
    {
        if (!EndShowDesktopIfLowered() && --_revealChecksLeft <= 0)
        {
            _revealTimer.Stop(); // anything later is caught by the recovery timer
        }
    }

    private bool EndShowDesktopIfLowered()
    {
        if (_placement.IsDesktopRaised())
        {
            return false;
        }

        _revealTimer.Stop();
        _showDesktopActive = false;
        _showDesktopUnfocused = false;
        ReapplyPlacement("desktopRevealEnded");
        _ = _log.DebugAsync("placement", "Show Desktop ended; restored desktop placement.");
        return true;
    }

    private void RaiseForShowDesktop(SkinWindow window)
    {
        _placement.ApplyShowDesktopPlacement(window, _config);
        if (_showDesktopUnfocused)
        {
            _placement.PlaceJustAboveDesktop(window);
        }
    }

    // Deferred: this arrives in the middle of Windows minimizing the window.
    private void OnWindowMinimized() => UiThread.Post(() => ApplyShowDesktop("minimized"));

    private void ApplyShowDesktop(string reason)
    {
        if (_showDesktopActive && !_showDesktopUnfocused)
        {
            return;
        }

        _showDesktopActive = true;
        _showDesktopUnfocused = false;
        foreach (var window in _windows)
        {
            RaiseForShowDesktop(window);
        }

        _visibility.Refresh();
        _ = _log.DebugAsync("placement", "Show Desktop detected; raised the desktop.", Json.Obj(("reason", reason)));
    }

    // ---- Not drawing what nobody sees --------------------------------------

    private void OnVisibilityChanged()
    {
        foreach (var window in _windows)
        {
            window.NotifyDesktopVisibility(!IsCovered(window));
        }

        UpdateRendering();
    }

    private bool IsCovered(SkinWindow window) => !_showDesktopActive && _visibility.IsCovered(window.TargetBounds);

    private void UpdateRendering(bool coveredLongEnough = false)
    {
        var nobodyWatching = _services.Power.DisplayOff || _services.Power.Locked;
        var pauseWhenCovered = _config.Performance.PauseWhenFullscreenAppActive;
        var waiting = false;
        foreach (var window in _windows)
        {
            var covered = pauseWhenCovered && IsCovered(window);
            if (nobodyWatching || (covered && coveredLongEnough))
            {
                window.SetRendering(false);
            }
            else if (!covered)
            {
                window.SetRendering(true);
            }
            else
            {
                // Pausing right away would make switching between windows flicker.
                waiting |= window.IsRendering;
            }
        }

        if (waiting)
        {
            _pauseTimer.Start(CoveredGrace);
        }
        else
        {
            _pauseTimer.Stop();
        }
    }

    private void UpdateFrameRates()
    {
        // On battery the desktop holds still but stays usable: one frame a second still shows changes.
        var still = _config.Performance.PauseWhenOnBattery && _services.Power.OnBattery;
        double? frameRate = still
            ? 1
            : _config.Performance.TargetFrameRate is > 0 and var target ? target : null;
        foreach (var window in _windows)
        {
            window.SetFrameRate(frameRate, still);
        }
    }

    /// <summary>
    /// The runtime only collects garbage when it runs short, which an idle
    /// desktop never does. After a burst of work (startup, large images) this
    /// returns the leftovers to Windows.
    /// </summary>
    private void TrimMemory()
    {
        const long worthCollecting = 4 * 1024 * 1024;
        var allocated = GC.GetTotalAllocatedBytes();
        if (allocated - _allocatedAtLastTrim > worthCollecting)
        {
            _allocatedAtLastTrim = allocated;
            _ = Task.Run(() => GC.Collect(GC.MaxGeneration, GCCollectionMode.Aggressive, blocking: true, compacting: true));
        }
    }

    // ---- Actions for the bridge, tray, and CLI -----------------------------

    public Task ReloadSkinAsync() => UiThread.InvokeAsync(() =>
    {
        foreach (var window in _windows)
        {
            window.Reload();
        }
    });

    public Task ReloadMonitorSkinAsync(string monitorId) => UiThread.InvokeAsync(() => FindWindow(monitorId).Reload());

    public Task RefreshHostWindowsAsync() => UiThread.InvokeAsync(ApplyConfig);

    public async Task ReloadConfigAsync(string? changedSkinId)
    {
        var updated = await _configService.LoadOrCreateAsync().ConfigureAwait(false);
        await UiThread.InvokeAsync(() =>
        {
            updated.CopyTo(_config);
            var existing = _windows.ToArray();
            ApplyConfig();
            foreach (var window in _windows.Intersect(existing))
            {
                if (string.Equals(window.Skin.Manifest.Id, changedSkinId, StringComparison.OrdinalIgnoreCase))
                {
                    window.Reload();
                }
            }
        }).ConfigureAwait(false);
    }

    private void ApplyConfig()
    {
        _log.MinimumLevel = _config.App.LogLevel;
        _tray?.Refresh();
        RefreshWindows();
    }

    public Task OpenSettingsAsync() => UiThread.InvokeAsync(() =>
    {
        if (_settingsWindow is null)
        {
            _settingsWindow = new SettingsWindow(_services, ResolveSettingsSkin());
            _settingsWindow.Closed += () => _settingsWindow = null;
            _ = _settingsWindow.OpenAsync();
        }

        _settingsWindow.Show();
    });

    private ResolvedSkin ResolveSettingsSkin()
    {
        var store = new SkinStore(_paths);
        try
        {
            if (!_config.App.SafeMode)
            {
                return store.ResolveActiveSkinAsync(_config).GetAwaiter().GetResult();
            }
        }
        catch
        {
            // Settings must open even when the active skin is broken.
        }

        return new BundledSkins(_paths).ResolveFallbackAsync().GetAwaiter().GetResult();
    }

    public Task OpenLogsAsync() => Task.Run(() =>
    {
        Directory.CreateDirectory(_paths.LogsDirectory);
        Process.Start(new ProcessStartInfo { FileName = _paths.LogsDirectory, UseShellExecute = true })?.Dispose();
    });

    public async Task SetSafeModeAsync(bool enabled)
    {
        if (File.Exists(_paths.ConfigFile))
        {
            await new BackupService(_paths, AppVersion.Current).CreateConfigBackupAsync("safe-mode").ConfigureAwait(false);
        }

        _config.App.SafeMode = enabled;
        await _configService.SaveAsync(_config).ConfigureAwait(false);
        await RefreshHostWindowsAsync().ConfigureAwait(false);
    }

    public Task<PlacementDiagnostics> GetPlacementDiagnosticsAsync() =>
        UiThread.InvokeAsync(() => _placement.BuildDiagnostics(_config, _windows));

    public Task<PlacementReapplyResult> ReapplyPlacementAsync(string reason) =>
        UiThread.InvokeAsync(() => ReapplyPlacement(reason));

    public Task ExitAsync()
    {
        UiThread.Quit(0);
        return Task.CompletedTask;
    }

    public void ShowNotification(string title, string message) => UiThread.Post(() => _tray?.ShowNotification(title, message));

    public void ReportWebViewFailure(Exception exception)
    {
        if (_webViewFailureReported)
        {
            return;
        }

        _webViewFailureReported = true;
        // On its own thread: a message box must not freeze the other windows.
        new Thread(() => Win32.MessageBox(
            0,
            $"The desktop could not be shown because WebView2 did not start.\n\n{exception.Message}\n\nInstalling the WebView2 Runtime from Microsoft usually fixes this. Details are in the log folder.",
            "desktop.html",
            0x10)) { IsBackground = true }.Start();
    }

    public Task TakePreviewsAsync(string? skinId) => UiThread.InvokeAsync(async () =>
    {
        var store = new SkinPreviewStore(_paths);
        var showing = _windows
            .Where(window => skinId is null || string.Equals(window.Skin.Manifest.Id, skinId, StringComparison.OrdinalIgnoreCase))
            .ToArray();
        foreach (var window in showing)
        {
            var monitor = window.Monitor;
            var picture = await window.PhotographAsync();
            await store.SaveAsync(
                window.Skin.Manifest.Id,
                SkinPreviewStore.ScreenName(monitor?.Id, monitor is null || (monitor.IsPrimary && monitor.Id != SpanMonitorId)),
                picture.Large,
                picture.Small);
        }

        if (skinId is null || showing.Length > 0)
        {
            return;
        }

        // One at a time: each is a whole running skin.
        await _previewGate.WaitAsync();
        try
        {
            var skin = await new SkinStore(_paths).ResolveAsync(skinId, null);
            var monitors = _monitorService.GetMonitors();
            var monitor = monitors.FirstOrDefault(candidate => candidate.IsPrimary) ?? monitors[0];
            var picture = await PreviewWindow.PhotographAsync(_services, skin, monitor, MonitorService.GetVirtualBounds(monitors));
            await store.SaveAsync(skin.Manifest.Id, SkinPreviewStore.PrimaryScreen, picture.Large, picture.Small);
        }
        finally
        {
            _previewGate.Release();
        }
    }).Unwrap();

    // ---- Developer tools ----------------------------------------------------

    public Task<JsonNode?> EvaluateAsync(string? monitorId, string script) =>
        UiThread.InvokeAsync(() => FindWindow(monitorId).EvaluateAsync(script)).Unwrap();

    public Task<byte[]> CaptureScreenshotAsync(string? monitorId) =>
        UiThread.InvokeAsync(() => FindWindow(monitorId).CaptureScreenshotAsync()).Unwrap();

    public Task<ConsoleEntry[]> ReadConsoleAsync(string? monitorId, int maxEntries) => UiThread.InvokeAsync(() =>
        (monitorId is null ? _windows.ToArray() : [FindWindow(monitorId)])
            .SelectMany(window => window.ReadConsole(maxEntries))
            .OrderBy(entry => entry.Timestamp)
            .TakeLast(maxEntries)
            .ToArray());

    public Task<PerfReport> MeasureAsync(TimeSpan duration) => UiThread.InvokeAsync(async () =>
    {
        var windows = _windows.ToArray();
        var pagesBefore = await Task.WhenAll(windows.Select(TryReadCountersAsync));
        var processesBefore = ProcessUsage.Capture(_services.Browser.ProcessId);
        var clock = Stopwatch.StartNew();
        await Task.Delay(duration);
        var seconds = clock.Elapsed.TotalSeconds;
        var processesAfter = ProcessUsage.Capture(_services.Browser.ProcessId);
        var pagesAfter = await Task.WhenAll(windows.Select(TryReadCountersAsync));

        var skins = windows.Select((window, i) =>
        {
            var (before, after) = (pagesBefore[i], pagesAfter[i]);
            return new SkinPerf(
                window.MonitorId,
                window.Skin.Manifest.Id,
                window.IsRendering,
                Rate(before?.Frames, after?.Frames),
                Rate(before?.ScriptSeconds * 1000, after?.ScriptSeconds * 1000),
                after is null ? null : Math.Round(after.HeapBytes / 1048576, 1),
                after?.Nodes);
        }).ToArray();
        return new PerfReport(
            Math.Round(seconds, 1),
            processesAfter.Host.Since(processesBefore.Host, seconds),
            processesAfter.Browser.Since(processesBefore.Browser, seconds),
            skins);

        double? Rate(double? before, double? after) =>
            // A reload in between starts the counters over.
            before is null || after is null || after < before ? null : Math.Round((after.Value - before.Value) / seconds, 1);
    }).Unwrap();

    private static async Task<PageCounters?> TryReadCountersAsync(SkinWindow window)
    {
        try
        {
            return await window.ReadCountersAsync();
        }
        catch (Exception)
        {
            return null; // still loading, or showing something other than a skin
        }
    }

    private SkinWindow FindWindow(string? monitorId)
    {
        var window = monitorId is null
            ? _windows.FirstOrDefault()
            : _windows.FirstOrDefault(candidate =>
                string.Equals(candidate.MonitorId, monitorId, StringComparison.OrdinalIgnoreCase)
                // Shells mangle the \\.\ of \\.\DISPLAY1, so the plain name works too.
                || string.Equals(candidate.MonitorId?.TrimStart('\\', '.'), monitorId.TrimStart('\\', '.'), StringComparison.OrdinalIgnoreCase));
        return window ?? throw new InvalidOperationException(monitorId is null
            ? "No skin is being shown."
            : $"No active desktop.html host window is assigned to monitor '{monitorId}'.");
    }

    private sealed record WindowSpec(ResolvedSkin Skin, MonitorSnapshot? Monitor);
}
