using System.ComponentModel;
using System.Runtime.InteropServices;
using DesktopHtml.App.WebView;

namespace DesktopHtml.App.Native;

/// <summary>Windows' own "open" dialog, for one file or one folder.</summary>
internal static unsafe class FilePicker
{
    private const int Cancelled = unchecked((int)0x800704C7);
    private const uint PickFolders = 0x20, ForceFileSystem = 0x40, PathMustExist = 0x800;
    private const uint FileSystemPath = 0x80058000;

    private static readonly Guid FileOpenDialog = new("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7");
    private static readonly Guid FileOpenDialogInterface = new("d57c7288-d4ad-4768-be02-9d969532d960");

    /// <summary>Returns the chosen path, or null if the dialog was closed without choosing.</summary>
    public static Task<string?> PickAsync(nint owner, bool folder, string? title, string? extension)
    {
        var completion = new TaskCompletionSource<string?>(TaskCreationOptions.RunContinuationsAsynchronously);
        // The dialog runs its own message loop until it is closed; the desktop must not wait for that.
        var thread = new Thread(() =>
        {
            try
            {
                completion.SetResult(Pick(owner, folder, title, extension));
            }
            catch (Exception ex)
            {
                completion.SetException(ex);
            }
        }) { IsBackground = true, Name = "file picker" };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        return completion.Task;
    }

    private static string? Pick(nint owner, bool folder, string? title, string? extension)
    {
        void* created;
        fixed (Guid* type = &FileOpenDialog, wanted = &FileOpenDialogInterface)
        {
            Check(CoCreateInstance(type, null, 1, wanted, &created));
        }

        using var dialog = new ComPtr(created);
        uint options;
        Check(((delegate* unmanaged<void*, uint*, int>)dialog.Slot(10))(dialog.Pointer, &options));
        options |= ForceFileSystem | PathMustExist | (folder ? PickFolders : 0);
        Check(((delegate* unmanaged<void*, uint, int>)dialog.Slot(9))(dialog.Pointer, options));
        if (title is not null)
        {
            fixed (char* text = title)
            {
                Check(((delegate* unmanaged<void*, char*, int>)dialog.Slot(17))(dialog.Pointer, text));
            }
        }

        if (!folder && extension is not null)
        {
            var pattern = "*." + extension.TrimStart('*', '.');
            fixed (char* text = pattern)
            {
                var filter = new Filter { Name = text, Pattern = text };
                Check(((delegate* unmanaged<void*, uint, Filter*, int>)dialog.Slot(4))(dialog.Pointer, 1, &filter));
            }
        }

        var shown = ((delegate* unmanaged<void*, nint, int>)dialog.Slot(3))(dialog.Pointer, owner);
        if (shown == Cancelled)
        {
            return null;
        }

        Check(shown);
        void* chosen;
        Check(((delegate* unmanaged<void*, void**, int>)dialog.Slot(20))(dialog.Pointer, &chosen));
        using var item = new ComPtr(chosen);
        char* path;
        Check(((delegate* unmanaged<void*, uint, char**, int>)item.Slot(5))(item.Pointer, FileSystemPath, &path));
        return ComPtr.TakeString(path);
    }

    private static void Check(int result)
    {
        if (result < 0)
        {
            throw new Win32Exception(result, $"The file dialog failed (0x{result:X8}).");
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Filter
    {
        public char* Name;
        public char* Pattern;
    }

    [DllImport("ole32.dll")]
    private static extern int CoCreateInstance(Guid* type, void* outer, uint context, Guid* wanted, void** result);
}
