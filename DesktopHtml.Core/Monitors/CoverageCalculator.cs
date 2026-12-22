namespace DesktopHtml.Core.Monitors;

/// <summary>Works out whether windows hide a desktop surface completely, alone or together (e.g. two snapped halves).</summary>
public static class CoverageCalculator
{
    // Snapped and maximized windows can leave hairline gaps; nobody is watching the wallpaper through them.
    private const int IgnoredSliver = 4;

    /// <summary>
    /// Returns how many of the leading <paramref name="windows"/> (topmost first) are needed to hide
    /// <paramref name="target"/>, or null when some of it stays visible.
    /// </summary>
    public static int? CountNeededToCover(DesktopRectangle target, IReadOnlyList<DesktopRectangle> windows)
    {
        if (target.Width <= 0 || target.Height <= 0)
        {
            return null;
        }

        var visible = new List<DesktopRectangle> { target };
        for (var i = 0; i < windows.Count; i++)
        {
            var remaining = new List<DesktopRectangle>(visible.Count + 3);
            foreach (var piece in visible)
            {
                Subtract(piece, windows[i], remaining);
            }

            if (remaining.Count == 0)
            {
                return i + 1;
            }

            visible = remaining;
        }

        return null;
    }

    private static void Subtract(DesktopRectangle piece, DesktopRectangle window, List<DesktopRectangle> remaining)
    {
        var left = Math.Max(piece.Left, window.Left);
        var top = Math.Max(piece.Top, window.Top);
        var right = Math.Min(piece.Right, window.Right);
        var bottom = Math.Min(piece.Bottom, window.Bottom);
        if (left >= right || top >= bottom)
        {
            remaining.Add(piece);
            return;
        }

        Add(piece.Left, piece.Top, piece.Right, top);
        Add(piece.Left, bottom, piece.Right, piece.Bottom);
        Add(piece.Left, top, left, bottom);
        Add(right, top, piece.Right, bottom);

        void Add(int l, int t, int r, int b)
        {
            if (r - l > IgnoredSliver && b - t > IgnoredSliver)
            {
                remaining.Add(new DesktopRectangle(l, t, r - l, b - t));
            }
        }
    }
}
