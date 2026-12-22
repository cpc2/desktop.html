using System.IO.Pipes;
using System.Text.Json.Nodes;
using DesktopHtml.Core.Ipc;
using DesktopHtml.Core.Logging;
using DesktopHtml.Core.Serialization;

namespace DesktopHtml.App;

/// <summary>
/// Answers the CLI over a named pipe that only the current user can open.
/// Connections are served side by side, so a slow command (a measurement, a
/// screenshot) does not make the next one fail.
/// </summary>
internal sealed class RuntimeCommandServer(IDesktopHostActions hostActions, LogService logService)
{
    private readonly IDesktopHostActions _hostActions = hostActions;
    private readonly LogService _logService = logService;
    private readonly CancellationTokenSource _stop = new();

    public void Start() => _ = Task.Run(() => RunAsync(_stop.Token));

    public void Stop() => _stop.Cancel();

    private async Task RunAsync(CancellationToken cancellationToken)
    {
        while (!cancellationToken.IsCancellationRequested)
        {
            NamedPipeServerStream? pipe = null;
            try
            {
                pipe = new NamedPipeServerStream(
                    RuntimeIpcDefaults.PipeName,
                    PipeDirection.InOut,
                    NamedPipeServerStream.MaxAllowedServerInstances,
                    PipeTransmissionMode.Byte,
                    PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
                await pipe.WaitForConnectionAsync(cancellationToken).ConfigureAwait(false);
                _ = ServeAsync(pipe, cancellationToken);
            }
            catch (Exception ex)
            {
                if (pipe is not null)
                {
                    await pipe.DisposeAsync().ConfigureAwait(false);
                }

                if (cancellationToken.IsCancellationRequested)
                {
                    return;
                }

                LogFailure(ex);
                await Task.Delay(1000, CancellationToken.None).ConfigureAwait(false);
            }
        }
    }

    private async Task ServeAsync(NamedPipeServerStream pipe, CancellationToken cancellationToken)
    {
        await using (pipe.ConfigureAwait(false))
        {
            try
            {
                await HandleConnectionAsync(pipe, cancellationToken).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
            }
            catch (Exception ex)
            {
                LogFailure(ex);
            }
        }
    }

    private void LogFailure(Exception ex) => _ = _logService.ErrorAsync("ipc", "Runtime command server error.", Json.Obj(
        ("error", ex.Message), ("type", ex.GetType().Name)));

    private async Task HandleConnectionAsync(NamedPipeServerStream pipe, CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(pipe, leaveOpen: true);
        await using var writer = new StreamWriter(pipe, leaveOpen: true) { AutoFlush = true };

        var requestLine = await reader.ReadLineAsync(cancellationToken).ConfigureAwait(false);
        var request = string.IsNullOrWhiteSpace(requestLine)
            ? null
            : Json.Deserialize<RuntimeCommandRequest>(requestLine);

        if (request is null || string.IsNullOrWhiteSpace(request.Id))
        {
            await WriteResponseAsync(writer, new RuntimeCommandResponse
            {
                Ok = false,
                Error = new RuntimeCommandError("INVALID_REQUEST", "IPC request is invalid.")
            }).ConfigureAwait(false);
            return;
        }

        _ = _logService.InfoAsync("ipc", "Runtime command received.", Json.Obj(("command", request.Command)));

        RuntimeCommandResponse response;
        try
        {
            var result = await ExecuteAsync(request).ConfigureAwait(false);
            response = new RuntimeCommandResponse
            {
                Id = request.Id,
                Ok = true,
                Result = result
            };
        }
        catch (Exception ex)
        {
            response = new RuntimeCommandResponse
            {
                Id = request.Id,
                Ok = false,
                Error = new RuntimeCommandError("COMMAND_FAILED", ex.Message)
            };
        }

        await WriteResponseAsync(writer, response).ConfigureAwait(false);
    }

    private async Task<JsonNode?> ExecuteAsync(RuntimeCommandRequest request)
    {
        switch (request.Command)
        {
            case "ping":
                return Json.Obj(("running", true));
            case "reloadSkin":
                await _hostActions.ReloadSkinAsync().ConfigureAwait(false);
                return Json.Obj(("reloaded", true));
            case "reloadMonitorSkin":
                var monitorId = GetRequiredString(request.Params, "monitorId");
                await _hostActions.ReloadMonitorSkinAsync(monitorId).ConfigureAwait(false);
                return Json.Obj(("reloaded", true), ("monitorId", monitorId));
            case "openSettings":
                await _hostActions.OpenSettingsAsync().ConfigureAwait(false);
                return Json.Obj(("opened", true));
            case "placementDiagnostics":
                var diagnostics = await _hostActions.GetPlacementDiagnosticsAsync().ConfigureAwait(false);
                return Json.ToNode(diagnostics);
            case "placementReapply":
                var reapplyResult = await _hostActions.ReapplyPlacementAsync("cli").ConfigureAwait(false);
                return Json.ToNode(reapplyResult);
            case "configChanged":
                await _hostActions.ReloadConfigAsync(GetOptionalString(request.Params, "skinId")).ConfigureAwait(false);
                return Json.Obj(("applied", true));
            case "eval":
                return Json.Obj(("value", await _hostActions.EvaluateAsync(
                    GetOptionalString(request.Params, "monitorId"),
                    GetRequiredString(request.Params, "script")).ConfigureAwait(false)));
            case "screenshot":
                var path = GetRequiredString(request.Params, "path");
                var image = await _hostActions.CaptureScreenshotAsync(GetOptionalString(request.Params, "monitorId")).ConfigureAwait(false);
                await File.WriteAllBytesAsync(path, image).ConfigureAwait(false);
                return Json.Obj(("path", path), ("bytes", image.Length));
            case "console":
                return Json.ToNode(await _hostActions.ReadConsoleAsync(
                    GetOptionalString(request.Params, "monitorId"),
                    GetOptionalInt32(request.Params, "maxEntries") ?? 100).ConfigureAwait(false));
            case "perf":
                var seconds = Math.Clamp(GetOptionalInt32(request.Params, "seconds") ?? 3, 1, 60);
                return Json.ToNode(await _hostActions.MeasureAsync(TimeSpan.FromSeconds(seconds)).ConfigureAwait(false));
            case "exit":
                _ = _hostActions.ExitAsync();
                return Json.Obj(("exiting", true));
            default:
                throw new InvalidOperationException($"Unknown runtime command '{request.Command}'.");
        }
    }

    private static string GetRequiredString(JsonObject? parameters, string propertyName)
    {
        if (parameters is null
            || !parameters.TryGetPropertyValue(propertyName, out var value)
            || value is null)
        {
            throw new InvalidOperationException($"Runtime command requires parameter '{propertyName}'.");
        }

        return value.GetValue<string>();
    }

    private static string? GetOptionalString(JsonObject? parameters, string propertyName) =>
        parameters?[propertyName]?.GetValue<string>();

    private static int? GetOptionalInt32(JsonObject? parameters, string propertyName) =>
        parameters?[propertyName]?.GetValue<int>();

    private static Task WriteResponseAsync(StreamWriter writer, RuntimeCommandResponse response) =>
        writer.WriteLineAsync(Json.Serialize(response));
}
