using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;
using DesktopHtml.Core.Serialization;
using Microsoft.Win32.SafeHandles;

namespace DesktopHtml.Core.Logging;

/// <summary>
/// JSON-lines log. Entries queue in memory and a single background writer
/// appends them in batches, so logging never blocks a bridge call on disk I/O.
/// The returned task completes once the entry is on disk; await it only when
/// the process is about to exit. The file rotates once at
/// <see cref="MaxFileBytes"/> (one previous file is kept), since the desktop
/// runs for weeks at a time.
/// </summary>
public sealed class LogService
{
    public const long MaxFileBytes = 4 * 1024 * 1024;

    private readonly AppPaths _paths;
    private readonly long _maxFileBytes;
    private readonly object _gate = new();
    private readonly object _writing = new();
    private StringBuilder _pending = new();
    private TaskCompletionSource? _flush;

    public LogService(AppPaths paths, long maxFileBytes = MaxFileBytes)
    {
        _paths = paths;
        _maxFileBytes = maxFileBytes;
    }

    /// <summary>Entries below this level are dropped: debug, info, warning, or error.</summary>
    public string MinimumLevel { get; set; } = "info";

    public bool IsEnabled(string level) => Rank(level) >= Rank(MinimumLevel);

    public Task DebugAsync(string category, string message, object? data = null, CancellationToken cancellationToken = default) =>
        WriteAsync("debug", category, message, data, cancellationToken);

    public Task InfoAsync(string category, string message, object? data = null, CancellationToken cancellationToken = default) =>
        WriteAsync("info", category, message, data, cancellationToken);

    public Task WarningAsync(string category, string message, object? data = null, CancellationToken cancellationToken = default) =>
        WriteAsync("warning", category, message, data, cancellationToken);

    public Task ErrorAsync(string category, string message, object? data = null, CancellationToken cancellationToken = default) =>
        WriteAsync("error", category, message, data, cancellationToken);

    public Task WriteAsync(
        string level,
        string category,
        string message,
        object? data = null,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();
        if (!IsEnabled(level))
        {
            return Task.CompletedTask;
        }

        var line = new JsonObject
        {
            ["timestamp"] = DateTimeOffset.Now.ToString("O"),
            ["level"] = level,
            ["category"] = category,
            ["message"] = message,
            ["data"] = Json.ToNode(data)
        }.ToJsonString(Json.Compact);

        lock (_gate)
        {
            _pending.Append(line).Append('\n');
            if (_flush is null)
            {
                _flush = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
                ThreadPool.UnsafeQueueUserWorkItem(static service => service.Flush(), this, preferLocal: false);
            }

            return _flush.Task;
        }
    }

    private void Flush()
    {
        // Entries that arrive during a write start another flush; it must wait its turn.
        lock (_writing)
        {
            FlushPending();
        }
    }

    private void FlushPending()
    {
        string text;
        TaskCompletionSource done;
        lock (_gate)
        {
            text = _pending.ToString();
            _pending = new StringBuilder();
            done = _flush!;
            _flush = null;
        }

        try
        {
            Append(Encoding.UTF8.GetBytes(text));
        }
        catch
        {
            // Logging must never take the desktop down.
        }
        finally
        {
            done.TrySetResult();
        }
    }

    private void Append(byte[] bytes)
    {
        Directory.CreateDirectory(_paths.LogsDirectory);
        for (var attempt = 0; ; attempt++)
        {
            try
            {
                RotateIfNeeded();
                // The CLI logs to the same file while the desktop runs. FileMode.Append
                // would seek to the end and then write there, so two processes could
                // overwrite each other; append-only access makes Windows do both at once.
                using var file = CreateFile(
                    GetCurrentLogFile(),
                    FileAppendData,
                    FileShare.ReadWrite | FileShare.Delete,
                    0,
                    OpenAlways,
                    0,
                    0);
                if (file.IsInvalid)
                {
                    throw new IOException("Could not open the log file.", new Win32Exception(Marshal.GetLastWin32Error()));
                }

                RandomAccess.Write(file, bytes, 0);
                return;
            }
            catch (IOException) when (attempt < 4)
            {
                Thread.Sleep(25 * (attempt + 1));
            }
        }
    }

    private void RotateIfNeeded()
    {
        var file = new FileInfo(GetCurrentLogFile());
        if (!file.Exists || file.Length < _maxFileBytes)
        {
            return;
        }

        try
        {
            File.Move(file.FullName, Path.Combine(_paths.LogsDirectory, "desktop-html.1.log"), overwrite: true);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Another process has the log open; rotate on a later write.
        }
    }

    public IReadOnlyList<string> ReadLines(int maxLines = 200)
    {
        var logFile = GetCurrentLogFile();
        if (!File.Exists(logFile))
        {
            return Array.Empty<string>();
        }

        var limit = Math.Clamp(maxLines, 1, 5000);
        var lines = new Queue<string>(limit);
        using var stream = new FileStream(logFile, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        using var reader = new StreamReader(stream, Encoding.UTF8);
        while (reader.ReadLine() is { } line)
        {
            if (lines.Count == limit)
            {
                lines.Dequeue();
            }

            lines.Enqueue(line);
        }

        return lines.ToArray();
    }

    public string GetCurrentLogFile() => Path.Combine(_paths.LogsDirectory, "desktop-html.log");

    private const uint FileAppendData = 0x0004;
    private const uint OpenAlways = 4;

    [DllImport("kernel32.dll", EntryPoint = "CreateFileW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateFile(
        string path, uint access, FileShare share, nint security, uint disposition, uint flags, nint template);

    private static int Rank(string level) => level.ToLowerInvariant() switch
    {
        "debug" or "trace" => 0,
        "warning" or "warn" => 2,
        "error" => 3,
        _ => 1
    };
}
