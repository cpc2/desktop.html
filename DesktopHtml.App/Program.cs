using System.Runtime.InteropServices;
using DesktopHtml.App.Native;
using DesktopHtml.Core;
using DesktopHtml.Core.Configuration;
using DesktopHtml.Core.Ipc;
using DesktopHtml.Core.Logging;
using DesktopHtml.Core.Serialization;
using DesktopHtml.Core.Skins;
using Velopack;

namespace DesktopHtml.App;

public static class Program
{
    private const int AttachParentProcess = -1;
    private const int StandardOutput = -11;

    /// <summary>The windowed executable, also when running as its console twin desktop-html.com.</summary>
    public static string ExecutablePath { get; } =
        Path.ChangeExtension(Environment.ProcessPath, ".exe")
        ?? throw new InvalidOperationException("Could not determine the desktop-html executable path.");

    [STAThread]
    public static int Main(string[] args)
    {
        // Must precede Velopack, monitor enumeration, and any HWND creation so
        // Windows never virtualizes monitor coordinates.
        DpiAwarenessBootstrap.EnablePerMonitorV2();

        // Must run first: handles Velopack install/update/uninstall hooks
        // (Start Menu shortcuts, version migration) and exits early during them.
        VelopackApp.Build().Run();

        var paths = AppPaths.CreateDefault();
        return args.Length > 0 ? RunCommand(args, paths) : RunDesktop(paths);
    }

    private static int RunCommand(string[] args, AppPaths paths)
    {
        // The windowed program has no console of its own; borrow the caller's
        // unless output is already going somewhere (a pipe, a file, a console).
        if (GetStdHandle(StandardOutput) is 0 or -1)
        {
            AttachConsole(AttachParentProcess);
        }

        paths.EnsureCreated();
        new BundledSkins(paths).Install();
        return CliRunner.RunAsync(args, paths, new ConfigService(paths)).GetAwaiter().GetResult();
    }

    private static int RunDesktop(AppPaths paths)
    {
        // Only one desktop host may run at a time; a second launch just surfaces
        // the settings window of the running instance.
        using var singleInstanceMutex = new Mutex(
            initiallyOwned: true, @"Local\desktop-html-host" + RuntimeIpcDefaults.InstanceSuffix, out var isFirstInstance);
        if (!isFirstInstance)
        {
            try
            {
                new RuntimeIpcClient().SendAsync("openSettings").GetAwaiter().GetResult();
            }
            catch
            {
                // The running instance is still starting up or shutting down; nothing else to do.
            }

            return 0;
        }

        paths.EnsureCreated();
        var log = new LogService(paths);
        AppDomain.CurrentDomain.UnhandledException += (_, e) =>
            log.ErrorAsync("app", "Unhandled exception.", Json.Obj(("error", e.ExceptionObject.ToString()))).Wait(TimeSpan.FromSeconds(2));

        UiThread.Initialize();
        UiThread.UnhandledException += ex => _ = log.ErrorAsync("app", "Unexpected error.", Json.Obj(("error", ex.ToString())));

        // The browser takes longest to start, so it gets going first.
        var browser = new BrowserHost(paths);
        browser.Start();

        var configService = new ConfigService(paths);
        var config = LoadConfig(configService, paths, log);
        log.MinimumLevel = config.App.LogLevel;
        _ = log.InfoAsync("app", "desktop.html starting.", Json.Obj(
            ("version", AppVersion.Current),
            ("dpiAwareness", DpiAwarenessBootstrap.DescribeCurrentThread())));

        var host = new DesktopHost(paths, config, configService, log, browser);
        host.Start();
        var exitCode = UiThread.Run();
        host.Stop();
        log.InfoAsync("app", "desktop.html stopped.").Wait(TimeSpan.FromSeconds(2));
        return exitCode;
    }

    /// <summary>An unreadable config must not leave the user without a desktop; it is set aside, not overwritten.</summary>
    private static DesktopHtmlConfig LoadConfig(ConfigService service, AppPaths paths, LogService log)
    {
        try
        {
            return service.LoadOrCreateAsync().GetAwaiter().GetResult();
        }
        catch (System.Text.Json.JsonException ex)
        {
            var copy = $"{paths.ConfigFile}.invalid-{DateTime.Now:yyyyMMdd-HHmmss}";
            File.Move(paths.ConfigFile, copy, overwrite: true);
            _ = log.ErrorAsync("app", "config.json could not be read; starting with defaults.", Json.Obj(("error", ex.Message), ("savedAs", copy)));
            return service.LoadOrCreateAsync().GetAwaiter().GetResult();
        }
    }

    [DllImport("kernel32.dll")]
    private static extern bool AttachConsole(int processId);

    [DllImport("kernel32.dll")]
    private static extern nint GetStdHandle(int handle);
}
