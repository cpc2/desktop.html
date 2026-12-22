using DesktopHtml.Core.Monitors;

namespace DesktopHtml.Tests;

public sealed class CoverageCalculatorTests
{
    private static readonly DesktopRectangle Desktop = new(0, 0, 1920, 1040);

    [Fact]
    public void MaximizedWindow_CoversDesktop() =>
        Assert.Equal(1, Count(new DesktopRectangle(-8, -8, 1936, 1056)));

    [Fact]
    public void SnappedHalves_CoverDesktopTogether() =>
        Assert.Equal(2, Count(new(0, 0, 960, 1040), new(960, 0, 960, 1040), new(100, 100, 50, 50)));

    [Fact]
    public void WindowOnAnotherMonitor_DoesNotCount() =>
        Assert.Null(Count(new DesktopRectangle(-1920, 0, 1920, 1040)));

    [Fact]
    public void VisibleCorner_KeepsDesktopVisible() =>
        Assert.Null(Count(new(0, 0, 1920, 900), new(0, 900, 1800, 140)));

    [Fact]
    public void HairlineGap_IsIgnored() =>
        Assert.Equal(2, Count(new(0, 0, 959, 1040), new(961, 0, 959, 1039)));

    [Fact]
    public void NoWindows_LeavesDesktopVisible() => Assert.Null(Count());

    private static int? Count(params DesktopRectangle[] windows) =>
        CoverageCalculator.CountNeededToCover(Desktop, windows);
}
