using System.Collections.Concurrent;

namespace DesktopHtml.App.Native;

/// <summary>
/// A background STA thread for shell and disk work. Shell COM objects need a
/// single-threaded apartment, and slow disks or network paths must not stall
/// the UI thread. Requests run in order; the thread exits when idle.
/// </summary>
internal sealed class ShellWorker
{
    /// <summary>Icons and directory listings.</summary>
    public static ShellWorker Reads { get; } = new();

    /// <summary>File changes, kept apart so a long copy does not hold up icons.</summary>
    public static ShellWorker Writes { get; } = new();

    private static readonly TimeSpan IdleTimeout = TimeSpan.FromSeconds(20);
    private readonly BlockingCollection<Action> _queue = new();
    private readonly object _gate = new();
    private bool _running;

    public Task<T> RunAsync<T>(Func<T> work)
    {
        var completion = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        lock (_gate)
        {
            _queue.Add(() =>
            {
                try
                {
                    completion.SetResult(work());
                }
                catch (Exception ex)
                {
                    completion.SetException(ex);
                }
            });

            if (!_running)
            {
                _running = true;
                var thread = new Thread(Run) { IsBackground = true, Name = "shell" };
                thread.SetApartmentState(ApartmentState.STA);
                thread.Start();
            }
        }

        return completion.Task;
    }

    private void Run()
    {
        while (true)
        {
            if (_queue.TryTake(out var work, IdleTimeout))
            {
                work();
                continue;
            }

            lock (_gate)
            {
                if (_queue.Count == 0)
                {
                    _running = false;
                    return;
                }
            }
        }
    }
}
