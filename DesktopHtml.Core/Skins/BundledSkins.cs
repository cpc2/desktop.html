using System.Security.Cryptography;
using System.Text;
using DesktopHtml.Core.Serialization;

namespace DesktopHtml.Core.Skins;

/// <summary>What was installed from the app's own skins folder, kept in bundled-skins.json.</summary>
public sealed class BundledSkinRecord
{
    /// <summary>Identifies the set of files that shipped with the app; nothing needs doing while it is the same.</summary>
    public string Stamp { get; set; } = "";

    /// <summary>Skin id to the hash it was installed with, or an empty string for a skin that was already there.</summary>
    public Dictionary<string, string> Installed { get; set; } = new();
}

/// <summary>
/// The skins that ship with the app (the repository's skins folder, next to the
/// program). They are copied to the user's skins folder, where they belong to
/// the user: an edited skin is never overwritten and a deleted one stays
/// deleted. Only copies nobody touched are updated with the app.
/// </summary>
public sealed class BundledSkins(AppPaths paths, string? sourceDirectory = null)
{
    public const string DefaultId = "desktop-html.sampler";

    public static string DefaultSource { get; } = Path.Combine(AppContext.BaseDirectory, "skins");

    private readonly string _source = sourceDirectory ?? DefaultSource;

    /// <summary>The short names <c>skin scaffold --template</c> takes, such as "sampler".</summary>
    public static IReadOnlyList<string> TemplateNames(string? sourceDirectory = null) =>
        SkinDirectories(sourceDirectory ?? DefaultSource).Select(TemplateName).ToArray();

    public static string? FindTemplate(string name, string? sourceDirectory = null) =>
        SkinDirectories(sourceDirectory ?? DefaultSource).FirstOrDefault(directory => TemplateName(directory) == name);

    public void Install()
    {
        using var mutex = new Mutex(false, @"Local\DesktopHtmlBundledSkins");
        try
        {
            mutex.WaitOne();
        }
        catch (AbandonedMutexException)
        {
            // Another instance was ended while it was copying; the record tells what is left to do.
        }

        try
        {
            var recordFile = Path.Combine(paths.Root, "bundled-skins.json");
            var record = ReadRecord(recordFile);
            var stamp = CreateStamp();
            if (stamp == record.Stamp || stamp.Length == 0)
            {
                return;
            }

            foreach (var source in SkinDirectories(_source))
            {
                InstallSkin(source, record.Installed);
            }

            record.Stamp = stamp;
            Directory.CreateDirectory(paths.Root);
            File.WriteAllText(recordFile, Json.Serialize(record, indented: true));
        }
        finally
        {
            mutex.ReleaseMutex();
        }
    }

    /// <summary>The default skin straight from the app's folder: always there, whatever happened to the user's copy.</summary>
    public Task<ResolvedSkin> ResolveFallbackAsync() =>
        new SkinStore(paths with { SkinsDirectory = _source }).ResolveAsync(DefaultId, "index.html");

    private void InstallSkin(string source, Dictionary<string, string> installed)
    {
        var id = Path.GetFileName(source);
        var target = Path.Combine(paths.SkinsDirectory, id);
        var present = Directory.Exists(target);

        if (!installed.TryGetValue(id, out var installedHash))
        {
            if (present)
            {
                installed[id] = "";
                return;
            }
        }
        else if (!present || installedHash.Length == 0 || Hash(target) != installedHash)
        {
            return;
        }

        var hash = Hash(source);
        if (hash == installedHash)
        {
            return;
        }

        // Copied aside first, so an interrupted copy never leaves half a skin behind.
        var staging = Path.Combine(paths.Root, "bundled-skin.tmp");
        if (Directory.Exists(staging))
        {
            Directory.Delete(staging, recursive: true);
        }

        SkinStore.CopyDirectory(source, staging);
        if (present)
        {
            Directory.Delete(target, recursive: true);
        }

        Directory.CreateDirectory(paths.SkinsDirectory);
        Directory.Move(staging, target);
        installed[id] = hash;
    }

    private static BundledSkinRecord ReadRecord(string file)
    {
        try
        {
            return File.Exists(file) ? Json.Deserialize<BundledSkinRecord>(File.ReadAllText(file)) ?? new() : new();
        }
        catch (System.Text.Json.JsonException)
        {
            return new();
        }
    }

    private string CreateStamp()
    {
        if (!Directory.Exists(_source))
        {
            return "";
        }

        var files = new DirectoryInfo(_source).EnumerateFiles("*", SearchOption.AllDirectories)
            .Select(file => $"{file.FullName}|{file.Length}|{file.LastWriteTimeUtc.Ticks}")
            .Order(StringComparer.Ordinal);
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join('\n', files))));
    }

    private static string Hash(string directory)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        foreach (var file in Directory.EnumerateFiles(directory, "*", SearchOption.AllDirectories).Order(StringComparer.OrdinalIgnoreCase))
        {
            hash.AppendData(Encoding.UTF8.GetBytes(Path.GetRelativePath(directory, file).ToLowerInvariant()));
            hash.AppendData(File.ReadAllBytes(file));
        }

        return Convert.ToHexString(hash.GetHashAndReset());
    }

    private static IEnumerable<string> SkinDirectories(string source) =>
        Directory.Exists(source)
            ? Directory.EnumerateDirectories(source).Where(directory => File.Exists(Path.Combine(directory, "manifest.json"))).Order(StringComparer.Ordinal)
            : [];

    private static string TemplateName(string directory)
    {
        var id = Path.GetFileName(directory);
        return id[(id.IndexOf('.') + 1)..];
    }
}
