using System.Diagnostics;
using System.Runtime.InteropServices;
using DesktopHtml.Core.Skins;

namespace DesktopHtml.App;

/// <summary>Memory and CPU totals of a group of processes at one moment.</summary>
internal sealed record ProcessUsage(int Count, double PrivateMb, double CpuSeconds)
{
    public ProcessPerf Since(ProcessUsage earlier, double seconds) => new(
        Count,
        Math.Round(PrivateMb, 1),
        Math.Round(Math.Max(0, CpuSeconds - earlier.CpuSeconds) / seconds * 100, 1));

    /// <summary>Measures this process and the browser process with all its helpers.</summary>
    public static (ProcessUsage Host, ProcessUsage Browser) Capture(uint browserProcessId) =>
        (Sum([(uint)Environment.ProcessId]), Sum(browserProcessId == 0 ? [] : FindTree(browserProcessId)));

    private static ProcessUsage Sum(IReadOnlyCollection<uint> processIds)
    {
        var (count, bytes, cpu) = (0, 0L, 0.0);
        foreach (var id in processIds)
        {
            try
            {
                using var process = Process.GetProcessById((int)id);
                bytes += process.PrivateMemorySize64;
                cpu += process.TotalProcessorTime.TotalSeconds;
                count++;
            }
            catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception)
            {
                // It exited in the meantime.
            }
        }

        return new ProcessUsage(count, bytes / 1048576.0, cpu);
    }

    private static unsafe List<uint> FindTree(uint root)
    {
        var tree = new List<uint> { root };
        var parents = new List<(uint Id, uint Parent)>();
        var snapshot = CreateToolhelp32Snapshot(0x2, 0);
        if (snapshot == -1)
        {
            return tree;
        }

        var entry = new ProcessEntry { Size = (uint)sizeof(ProcessEntry) };
        for (var more = Process32First(snapshot, &entry); more; more = Process32Next(snapshot, &entry))
        {
            parents.Add((entry.ProcessId, entry.ParentProcessId));
        }

        CloseHandle(snapshot);
        for (var i = 0; i < tree.Count; i++)
        {
            tree.AddRange(parents.Where(process => process.Parent == tree[i] && !tree.Contains(process.Id)).Select(process => process.Id).ToArray());
        }

        return tree;
    }

    [StructLayout(LayoutKind.Sequential)]
    private unsafe struct ProcessEntry
    {
        public uint Size;
        public uint Usage;
        public uint ProcessId;
        public nuint DefaultHeapId;
        public uint ModuleId;
        public uint Threads;
        public uint ParentProcessId;
        public int BasePriority;
        public uint Flags;
        public fixed char ExeFile[260];
    }

    [DllImport("kernel32.dll")]
    private static extern nint CreateToolhelp32Snapshot(uint flags, uint processId);

    [DllImport("kernel32.dll", EntryPoint = "Process32FirstW")]
    private static extern unsafe bool Process32First(nint snapshot, ProcessEntry* entry);

    [DllImport("kernel32.dll", EntryPoint = "Process32NextW")]
    private static extern unsafe bool Process32Next(nint snapshot, ProcessEntry* entry);

    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(nint handle);
}
