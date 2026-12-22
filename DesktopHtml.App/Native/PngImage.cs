using System.Buffers.Binary;
using System.IO.Compression;
using System.Runtime.InteropServices;

namespace DesktopHtml.App.Native;

/// <summary>Turns GDI bitmaps and icons into PNG files without an imaging framework.</summary>
internal static unsafe class PngImage
{
    [StructLayout(LayoutKind.Sequential)]
    private struct IconInfo
    {
        public int IsIcon;
        public int HotspotX;
        public int HotspotY;
        public nint Mask;
        public nint Color;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Bitmap
    {
        public int Type;
        public int Width;
        public int Height;
        public int WidthBytes;
        public ushort Planes;
        public ushort BitsPixel;
        public nint Bits;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BitmapInfoHeader
    {
        public int Size;
        public int Width;
        public int Height;
        public short Planes;
        public short BitCount;
        public int Compression;
        public int SizeImage;
        public int XPelsPerMeter;
        public int YPelsPerMeter;
        public int ColorsUsed;
        public int ColorsImportant;
        public fixed uint Masks[4];
    }

    public static byte[]? FromIcon(nint icon)
    {
        IconInfo info;
        if (!GetIconInfo(icon, &info))
        {
            return null;
        }

        try
        {
            if (info.Color == 0)
            {
                return null; // monochrome icons do not occur in the shell image lists
            }

            var color = ReadPixels(info.Color, out var width, out var height);
            if (color is null)
            {
                return null;
            }

            // Icons without an alpha channel carry transparency in the mask instead.
            if (!HasAlpha(color) && info.Mask != 0 && ReadPixels(info.Mask, out _, out _) is { } mask && mask.Length >= color.Length)
            {
                for (var i = 0; i < color.Length; i += 4)
                {
                    color[i + 3] = mask[i] == 0 ? (byte)255 : (byte)0;
                }
            }

            return Encode(color, width, height);
        }
        finally
        {
            DeleteObject(info.Color);
            DeleteObject(info.Mask);
        }
    }

    public static byte[]? FromBitmap(nint bitmap)
    {
        var pixels = ReadPixels(bitmap, out var width, out var height);
        if (pixels is null)
        {
            return null;
        }

        if (!HasAlpha(pixels))
        {
            for (var i = 3; i < pixels.Length; i += 4)
            {
                pixels[i] = 255;
            }
        }

        return Encode(pixels, width, height);
    }

    private static bool HasAlpha(byte[] pixels)
    {
        for (var i = 3; i < pixels.Length; i += 4)
        {
            if (pixels[i] != 0)
            {
                return true;
            }
        }

        return false;
    }

    private static byte[]? ReadPixels(nint bitmap, out int width, out int height)
    {
        Bitmap info;
        width = height = 0;
        if (GetObject(bitmap, sizeof(Bitmap), &info) == 0 || info.Width <= 0 || info.Height <= 0)
        {
            return null;
        }

        width = info.Width;
        height = info.Height;
        var header = new BitmapInfoHeader
        {
            Size = 40,
            Width = width,
            Height = -height, // top-down
            Planes = 1,
            BitCount = 32
        };
        var pixels = new byte[checked(width * height * 4)];
        var screen = GetDC(0);
        try
        {
            fixed (byte* bits = pixels)
            {
                return GetDIBits(screen, bitmap, 0, (uint)height, bits, &header, 0) == 0 ? null : pixels;
            }
        }
        finally
        {
            _ = ReleaseDC(0, screen);
        }
    }

    /// <summary>Encodes top-down BGRA pixels.</summary>
    public static byte[] Encode(byte[] bgra, int width, int height)
    {
        var stride = width * 4;
        var rows = new byte[(stride + 1) * height];
        for (var y = 0; y < height; y++)
        {
            var source = y * stride;
            var target = y * (stride + 1);
            rows[target++] = 0; // no filter
            for (var x = 0; x < width; x++, source += 4, target += 4)
            {
                rows[target] = bgra[source + 2];
                rows[target + 1] = bgra[source + 1];
                rows[target + 2] = bgra[source];
                rows[target + 3] = bgra[source + 3];
            }
        }

        using var output = new MemoryStream();
        output.Write([0x89, (byte)'P', (byte)'N', (byte)'G', 0x0D, 0x0A, 0x1A, 0x0A]);

        Span<byte> header = stackalloc byte[13];
        BinaryPrimitives.WriteInt32BigEndian(header, width);
        BinaryPrimitives.WriteInt32BigEndian(header[4..], height);
        header[8] = 8; // bits per channel
        header[9] = 6; // RGBA
        header[10..].Clear();
        WriteChunk(output, "IHDR"u8, header);

        using var compressed = new MemoryStream();
        using (var zlib = new ZLibStream(compressed, CompressionLevel.Fastest, leaveOpen: true))
        {
            zlib.Write(rows);
        }

        WriteChunk(output, "IDAT"u8, compressed.GetBuffer().AsSpan(0, (int)compressed.Length));
        WriteChunk(output, "IEND"u8, []);
        return output.ToArray();
    }

    private static void WriteChunk(Stream output, ReadOnlySpan<byte> type, ReadOnlySpan<byte> data)
    {
        Span<byte> number = stackalloc byte[4];
        BinaryPrimitives.WriteInt32BigEndian(number, data.Length);
        output.Write(number);
        output.Write(type);
        output.Write(data);

        BinaryPrimitives.WriteUInt32BigEndian(number, ~UpdateCrc(UpdateCrc(uint.MaxValue, type), data));
        output.Write(number);
    }

    private static readonly uint[] CrcTable = CreateCrcTable();

    private static uint[] CreateCrcTable()
    {
        var table = new uint[256];
        for (uint i = 0; i < table.Length; i++)
        {
            var value = i;
            for (var bit = 0; bit < 8; bit++)
            {
                value = (value & 1) != 0 ? 0xEDB88320 ^ (value >> 1) : value >> 1;
            }

            table[i] = value;
        }

        return table;
    }

    private static uint UpdateCrc(uint crc, ReadOnlySpan<byte> data)
    {
        foreach (var value in data)
        {
            crc = CrcTable[(byte)(crc ^ value)] ^ (crc >> 8);
        }

        return crc;
    }

    [DllImport("user32.dll")]
    private static extern bool GetIconInfo(nint icon, IconInfo* info);

    [DllImport("gdi32.dll", EntryPoint = "GetObjectW")]
    private static extern int GetObject(nint handle, int size, void* data);

    [DllImport("gdi32.dll")]
    private static extern int GetDIBits(nint deviceContext, nint bitmap, uint start, uint lines, void* bits, BitmapInfoHeader* info, uint usage);

    [DllImport("gdi32.dll")]
    private static extern bool DeleteObject(nint handle);

    [DllImport("user32.dll")]
    private static extern nint GetDC(nint window);

    [DllImport("user32.dll")]
    private static extern int ReleaseDC(nint window, nint deviceContext);
}
