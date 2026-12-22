using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;

namespace DesktopHtml.App.WebView;

/// <summary>
/// Just enough COM to drive WebView2 from native-compiled code, where .NET's
/// built-in interop (and therefore the official managed wrapper) is unavailable.
/// </summary>
internal sealed unsafe class ComPtr : IDisposable
{
    private void* _pointer;

    /// <summary>Takes ownership of one reference.</summary>
    public ComPtr(void* pointer) => _pointer = pointer;

    public static ComPtr AddRef(void* pointer)
    {
        ((delegate* unmanaged<void*, uint>)(*(void***)pointer)[1])(pointer);
        return new ComPtr(pointer);
    }

    public bool IsAlive => _pointer is not null;

    public void* Pointer => _pointer is not null ? _pointer : throw new ObjectDisposedException(nameof(ComPtr));

    public void* Slot(int index) => (*(void***)Pointer)[index];

    /// <summary>Returns the requested interface, or null when this runtime does not implement it.</summary>
    public ComPtr? TryQuery(Guid iid)
    {
        void* result;
        var hr = ((delegate* unmanaged<void*, Guid*, void**, int>)Slot(0))(Pointer, &iid, &result);
        return hr >= 0 && result is not null ? new ComPtr(result) : null;
    }

    public void Dispose()
    {
        var pointer = _pointer;
        _pointer = null;
        if (pointer is not null)
        {
            ((delegate* unmanaged<void*, uint>)(*(void***)pointer)[2])(pointer);
        }
    }

    public static string TakeString(char* text)
    {
        if (text is null)
        {
            return "";
        }

        var result = new string(text);
        Marshal.FreeCoTaskMem((nint)text);
        return result;
    }
}

/// <summary>
/// A COM callback object. Every WebView2 handler interface is IUnknown plus one
/// Invoke with at most two pointer-sized arguments, so a single implementation
/// serves them all. It answers QueryInterface for any IID: WebView2 only ever
/// asks for the handler type it was handed.
/// </summary>
internal static unsafe class ComCallback
{
    public delegate void Handler(nint first, nint second);

    [StructLayout(LayoutKind.Sequential)]
    private struct Instance
    {
        public void** Vtable;
        public nint Target;
        public int References;
    }

    private static readonly void** Vtable = CreateVtable();

    private static void** CreateVtable()
    {
        var vtable = (void**)NativeMemory.Alloc(4, (nuint)sizeof(void*));
        vtable[0] = (delegate* unmanaged<Instance*, Guid*, void**, int>)&QueryInterface;
        vtable[1] = (delegate* unmanaged<Instance*, uint>)&AddRef;
        vtable[2] = (delegate* unmanaged<Instance*, uint>)&Release;
        vtable[3] = (delegate* unmanaged<Instance*, nint, nint, int>)&Invoke;
        return vtable;
    }

    /// <summary>Creates a callback holding one reference; call <see cref="ReleasePointer"/> after handing it over.</summary>
    public static void* Create(Handler handler)
    {
        var instance = (Instance*)NativeMemory.Alloc((nuint)sizeof(Instance));
        instance->Vtable = Vtable;
        instance->Target = GCHandle.ToIntPtr(GCHandle.Alloc(handler));
        instance->References = 1;
        return instance;
    }

    public static void ReleasePointer(void* callback) => ReleaseCore((Instance*)callback);

    [UnmanagedCallersOnly]
    private static int QueryInterface(Instance* self, Guid* iid, void** result)
    {
        Interlocked.Increment(ref self->References);
        *result = self;
        return 0;
    }

    [UnmanagedCallersOnly]
    private static uint AddRef(Instance* self) => (uint)Interlocked.Increment(ref self->References);

    [UnmanagedCallersOnly]
    private static uint Release(Instance* self) => ReleaseCore(self);

    private static uint ReleaseCore(Instance* self)
    {
        var count = Interlocked.Decrement(ref self->References);
        if (count == 0)
        {
            GCHandle.FromIntPtr(self->Target).Free();
            NativeMemory.Free(self);
        }

        return (uint)count;
    }

    [UnmanagedCallersOnly]
    private static int Invoke(Instance* self, nint first, nint second)
    {
        try
        {
            ((Handler)GCHandle.FromIntPtr(self->Target).Target!)(first, second);
        }
        catch (Exception ex)
        {
            // An exception must not unwind into the browser's native frames.
            Native.UiThread.ReportException(ex);
        }

        return 0;
    }
}
