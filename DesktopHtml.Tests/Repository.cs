namespace DesktopHtml.Tests;

internal static class Repository
{
    public static string Root { get; } = FindRoot();

    public static string Skins { get; } = Path.Combine(Root, "skins");

    private static string FindRoot()
    {
        for (var directory = new DirectoryInfo(AppContext.BaseDirectory); directory is not null; directory = directory.Parent)
        {
            if (File.Exists(Path.Combine(directory.FullName, "desktop-html.sln")))
            {
                return directory.FullName;
            }
        }

        throw new InvalidOperationException("Could not locate the repository root from the test output directory.");
    }
}
