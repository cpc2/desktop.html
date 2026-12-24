using System.Text.Json.Nodes;
using DesktopHtml.Core.Serialization;

namespace DesktopHtml.Core.Skins;

/// <summary>
/// Pictures of what skins look like, for the settings window. Those taken on
/// this machine show the user's own Desktop, so they stay in the app's data
/// folder. A skin can also ship one: preview.jpg, and preview-second.jpg if a
/// second monitor looks different.
/// </summary>
public sealed class SkinPreviewStore(AppPaths paths)
{
    /// <summary>The name pictures of the primary monitor go by, whatever Windows calls it at the moment.</summary>
    public const string PrimaryScreen = "primary";

    private const string SmallSuffix = ".small.jpg";
    private static readonly string[] ShippedExtensions = [".jpg", ".png", ".webp"];

    private readonly string _root = Path.Combine(paths.Root, "previews");

    public static string ScreenName(string? monitorId, bool isPrimary)
    {
        if (isPrimary)
        {
            return PrimaryScreen;
        }

        var invalid = Path.GetInvalidFileNameChars();
        var name = new string((monitorId ?? "").Where(character => !invalid.Contains(character)).ToArray()).Trim('.', ' ');
        return name.Length == 0 ? "screen" : name;
    }

    public async Task SaveAsync(string skinId, string screen, byte[] picture, byte[] small, CancellationToken cancellationToken = default)
    {
        var directory = GetDirectory(skinId);
        Directory.CreateDirectory(directory);
        await WriteAsync(Path.Combine(directory, screen + ".jpg"), picture, cancellationToken).ConfigureAwait(false);
        await WriteAsync(Path.Combine(directory, screen + SmallSuffix), small, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Lists the pictures of a skin, the primary monitor first. Shipped ones only fill in for missing ones.</summary>
    public JsonArray Describe(string skinId, string skinDirectory)
    {
        var pictures = new JsonArray();
        var directory = GetDirectory(skinId);
        var taken = Directory.Exists(directory)
            ? new DirectoryInfo(directory).EnumerateFiles("*.jpg").Where(file => !file.Name.EndsWith(SmallSuffix, StringComparison.OrdinalIgnoreCase)).ToArray()
            : [];
        foreach (var file in taken.OrderByDescending(file => Path.GetFileNameWithoutExtension(file.Name) == PrimaryScreen).ThenBy(file => file.Name))
        {
            var small = new FileInfo(file.FullName[..^4] + SmallSuffix);
            pictures.Add((JsonNode)Describe(Path.GetFileNameWithoutExtension(file.Name), file, small.Exists ? small : file, shipped: false));
        }

        if (taken.All(file => Path.GetFileNameWithoutExtension(file.Name) != PrimaryScreen) && FindShipped(skinDirectory, "preview") is { } main)
        {
            pictures.Insert(0, Describe(PrimaryScreen, main, main, shipped: true));
        }

        if (taken.All(file => Path.GetFileNameWithoutExtension(file.Name) == PrimaryScreen) && FindShipped(skinDirectory, "preview-second") is { } second)
        {
            pictures.Add((JsonNode)Describe("second", second, second, shipped: true));
        }

        return pictures;
    }

    public void Delete(string skinId)
    {
        var directory = GetDirectory(skinId);
        if (Directory.Exists(directory))
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    private string GetDirectory(string skinId) => Path.Combine(_root, skinId);

    private static FileInfo? FindShipped(string skinDirectory, string name) => ShippedExtensions
        .Select(extension => new FileInfo(Path.Combine(skinDirectory, name + extension)))
        .FirstOrDefault(file => file.Exists);

    private static JsonObject Describe(string screen, FileInfo picture, FileInfo small, bool shipped) => Json.Obj(
        ("screen", screen),
        ("image", ToUrl(picture)),
        ("small", ToUrl(small)),
        ("shipped", shipped),
        ("takenUtc", picture.LastWriteTimeUtc.ToString("O")));

    // The time makes the page load a picture again after it was retaken.
    private static string ToUrl(FileInfo file) => $"{new Uri(file.FullName).AbsoluteUri}?{file.LastWriteTimeUtc.Ticks}";

    private static async Task WriteAsync(string file, byte[] contents, CancellationToken cancellationToken)
    {
        // Replaced in one step, so the page never reads half a picture.
        var temporary = file + ".tmp";
        await File.WriteAllBytesAsync(temporary, contents, cancellationToken).ConfigureAwait(false);
        File.Move(temporary, file, overwrite: true);
    }
}
