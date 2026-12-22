using System.Runtime.InteropServices;

namespace DesktopHtml.Core.FileSystem;

public sealed record ShortcutTarget(string? Path, string? Arguments);

/// <summary>
/// Resolves Windows .lnk and .url shortcuts. Single home for the ShellLink COM
/// interop so the file system service, icon service, and bridge dispatcher all
/// share one implementation.
/// </summary>
public static class ShortcutResolver
{
    /// <summary>Resolves a .lnk file to its target path and arguments, or null.</summary>
    public static ShortcutTarget? ResolveTarget(string shortcutPath)
    {
        string? target = null;
        string? arguments = null;
        if (Thread.CurrentThread.GetApartmentState() == ApartmentState.STA)
        {
            Read();
        }
        else
        {
            // ShellLink is an apartment-threaded COM object.
            var thread = new Thread(Read);
#pragma warning disable CA1416
            thread.SetApartmentState(ApartmentState.STA);
#pragma warning restore CA1416
            thread.Start();
            thread.Join();
        }

        void Read()
        {
            try
            {
                (target, arguments) = ReadShellLink(shortcutPath);
            }
            catch (Exception)
            {
            }
        }

        return string.IsNullOrWhiteSpace(target) && string.IsNullOrWhiteSpace(arguments)
            ? null
            : new ShortcutTarget(
                string.IsNullOrWhiteSpace(target) ? null : target,
                string.IsNullOrWhiteSpace(arguments) ? null : arguments);
    }

    public static string? ResolveTargetPath(string shortcutPath) => ResolveTarget(shortcutPath)?.Path;

    /// <summary>
    /// Resolves a .lnk file to a directory when it points at one, including
    /// explorer.exe shortcuts whose directory is passed as an argument.
    /// </summary>
    public static string? ResolveDirectory(string shortcutPath)
    {
        var shortcut = ResolveTarget(shortcutPath);
        if (shortcut is null)
        {
            return null;
        }

        if (!string.IsNullOrWhiteSpace(shortcut.Path) && Directory.Exists(shortcut.Path))
        {
            return shortcut.Path;
        }

        if (!IsExplorerExecutable(shortcut.Path))
        {
            return null;
        }

        var explorerTarget = GetFirstExplorerPathArgument(shortcut.Arguments);
        return !string.IsNullOrWhiteSpace(explorerTarget) && Directory.Exists(explorerTarget)
            ? explorerTarget
            : null;
    }

    /// <summary>Reads the URL= line from a .url internet shortcut.</summary>
    public static string? GetUrlFromInternetShortcut(string path)
    {
        try
        {
            foreach (var line in File.ReadLines(path))
            {
                if (line.StartsWith("URL=", StringComparison.OrdinalIgnoreCase))
                {
                    return line.Substring(4).Trim();
                }
            }
        }
        catch
        {
        }

        return null;
    }

    /// <summary>Resolves a .url shortcut to a local directory when it uses a file:// URL.</summary>
    public static string? ResolveUrlShortcutDirectory(string path)
    {
        var targetUrl = GetUrlFromInternetShortcut(path);
        if (!string.IsNullOrEmpty(targetUrl) && targetUrl.StartsWith("file://", StringComparison.OrdinalIgnoreCase))
        {
            try
            {
                var localPath = Uri.UnescapeDataString(new Uri(targetUrl).LocalPath);
                if (Directory.Exists(localPath))
                {
                    return localPath;
                }
            }
            catch
            {
            }
        }

        return null;
    }

    private static bool IsExplorerExecutable(string? path) =>
        string.Equals(Path.GetFileName(path), "explorer.exe", StringComparison.OrdinalIgnoreCase);

    private static string? GetFirstExplorerPathArgument(string? arguments)
    {
        if (string.IsNullOrWhiteSpace(arguments))
        {
            return null;
        }

        var trimmed = arguments.Trim();
        foreach (var prefix in new[] { "/select,", "/e,", "/root," })
        {
            if (trimmed.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            {
                trimmed = trimmed[prefix.Length..].Trim();
                break;
            }
        }

        if (trimmed.StartsWith("\"", StringComparison.Ordinal))
        {
            var endQuote = trimmed.IndexOf('"', 1);
            if (endQuote > 1)
            {
                trimmed = trimmed[1..endQuote];
            }
        }
        else
        {
            var firstSpace = trimmed.IndexOf(' ');
            if (firstSpace > 0)
            {
                trimmed = trimmed[..firstSpace];
            }
        }

        trimmed = Environment.ExpandEnvironmentVariables(trimmed.Trim());
        return string.IsNullOrWhiteSpace(trimmed) ? null : trimmed;
    }

    // Called through the vtable: built-in COM interop is unavailable in native-compiled code.
    private static unsafe (string? Target, string? Arguments) ReadShellLink(string shortcutPath)
    {
        const uint slrNoUi = 1;
        var clsid = new Guid("00021401-0000-0000-C000-000000000046");
        var iidShellLink = new Guid("000214F9-0000-0000-C000-000000000046");
        var iidPersistFile = new Guid("0000010b-0000-0000-C000-000000000046");

        void* link = null;
        void* file = null;
        Marshal.ThrowExceptionForHR(CoInitializeEx(null, 2) is var init && init < 0 ? init : 0);
        try
        {
            Marshal.ThrowExceptionForHR(CoCreateInstance(&clsid, null, 1, &iidShellLink, &link));
            Marshal.ThrowExceptionForHR(((delegate* unmanaged<void*, Guid*, void**, int>)(*(void***)link)[0])(link, &iidPersistFile, &file));
            fixed (char* path = shortcutPath)
            {
                Marshal.ThrowExceptionForHR(((delegate* unmanaged<void*, char*, uint, int>)(*(void***)file)[5])(file, path, 0));
            }

            ((delegate* unmanaged<void*, void*, uint, int>)(*(void***)link)[19])(link, null, slrNoUi);

            const int capacity = 32768;
            var buffer = new char[capacity];
            fixed (char* text = buffer)
            {
                ((delegate* unmanaged<void*, char*, int, void*, uint, int>)(*(void***)link)[3])(link, text, capacity, null, 0);
                var target = new string(text);
                text[0] = '\0';
                ((delegate* unmanaged<void*, char*, int, int>)(*(void***)link)[10])(link, text, capacity);
                return (target, new string(text));
            }
        }
        finally
        {
            if (file is not null)
            {
                ((delegate* unmanaged<void*, uint>)(*(void***)file)[2])(file);
            }

            if (link is not null)
            {
                ((delegate* unmanaged<void*, uint>)(*(void***)link)[2])(link);
            }

            CoUninitialize();
        }
    }

    [DllImport("ole32.dll")]
    private static extern unsafe int CoInitializeEx(void* reserved, uint coInit);

    [DllImport("ole32.dll")]
    private static extern void CoUninitialize();

    [DllImport("ole32.dll")]
    private static extern unsafe int CoCreateInstance(Guid* clsid, void* outer, uint context, Guid* iid, void** instance);
}
