using System.Text.Json;
using System.Text.RegularExpressions;
using DesktopHtml.Core.Serialization;

namespace DesktopHtml.Core.Skins;

public sealed class SkinValidator
{
    private static readonly Regex AssetReferencePattern = new(
        """
        (?:
          \b(?:src|href)\s*=\s*["'](?<path>[^"']+)["']
          |
          url\(\s*["']?(?<path>[^"')]+)["']?\s*\)
        )
        """,
        RegexOptions.IgnoreCase | RegexOptions.IgnorePatternWhitespace | RegexOptions.Compiled);

    private static readonly Regex PrivateAbsolutePathPattern = new(
        @"[A-Za-z]:\\Users\\[^\\\s""']+",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public async Task<SkinValidationResult> ValidateAsync(
        string skinDirectory,
        bool strict = false,
        CancellationToken cancellationToken = default)
    {
        var errors = new List<string>();
        var warnings = new List<string>();
        var fullDirectory = Path.GetFullPath(skinDirectory);

        if (!Directory.Exists(fullDirectory))
        {
            return SkinValidationResult.Invalid(fullDirectory, ["Skin directory does not exist."]);
        }

        var manifestFile = Path.Combine(fullDirectory, "manifest.json");
        if (!File.Exists(manifestFile))
        {
            return SkinValidationResult.Invalid(fullDirectory, ["manifest.json is missing."]);
        }

        SkinManifest? manifest;
        try
        {
            await using var stream = File.OpenRead(manifestFile);
            manifest = await Json.DeserializeAsync<SkinManifest>(stream, cancellationToken, Json.Lenient)
                .ConfigureAwait(false);
        }
        catch (JsonException ex)
        {
            return SkinValidationResult.Invalid(fullDirectory, [$"manifest.json is invalid JSON: {ex.Message}"]);
        }

        if (manifest is null)
        {
            return SkinValidationResult.Invalid(fullDirectory, ["manifest.json did not contain a manifest object."]);
        }

        if (manifest.SchemaVersion <= 0)
        {
            errors.Add("schemaVersion must be greater than zero.");
        }

        if (string.IsNullOrWhiteSpace(manifest.Id))
        {
            errors.Add("id is required.");
        }

        if (string.IsNullOrWhiteSpace(manifest.Name))
        {
            errors.Add("name is required.");
        }

        if (string.IsNullOrWhiteSpace(manifest.Entry))
        {
            errors.Add("entry is required.");
        }
        else if (!IsSafeRelativePath(manifest.Entry))
        {
            errors.Add("entry must be a relative path inside the skin folder.");
        }
        else if (!File.Exists(Path.Combine(fullDirectory, manifest.Entry)))
        {
            errors.Add($"entry file does not exist: {manifest.Entry}");
        }

        foreach (var entry in manifest.Entries)
        {
            if (!IsSafeRelativePath(entry.Value))
            {
                errors.Add($"named entry '{entry.Key}' must point inside the skin folder.");
            }
            else if (!File.Exists(Path.Combine(fullDirectory, entry.Value)))
            {
                errors.Add($"named entry '{entry.Key}' file does not exist: {entry.Value}");
            }
        }

        if (strict)
        {
            await AddStrictValidationAsync(fullDirectory, errors, warnings, cancellationToken)
                .ConfigureAwait(false);
        }

        return errors.Count == 0
            ? SkinValidationResult.Valid(manifest, fullDirectory, warnings)
            : SkinValidationResult.Invalid(fullDirectory, errors, manifest, warnings);
    }

    public static bool IsSafeRelativePath(string relativePath)
    {
        if (string.IsNullOrWhiteSpace(relativePath) || Path.IsPathRooted(relativePath))
        {
            return false;
        }

        var normalized = relativePath.Replace('\\', '/');
        return !normalized.Split('/').Any(part => part is ".." or "");
    }

    private static async Task AddStrictValidationAsync(
        string skinDirectory,
        List<string> errors,
        List<string> warnings,
        CancellationToken cancellationToken)
    {
        foreach (var file in Directory.EnumerateFiles(skinDirectory, "*", SearchOption.AllDirectories))
        {
            var extension = Path.GetExtension(file).ToLowerInvariant();
            if (extension is not (".html" or ".htm" or ".css" or ".js" or ".json"))
            {
                continue;
            }

            var relativeFile = Path.GetRelativePath(skinDirectory, file);
            var content = await File.ReadAllTextAsync(file, cancellationToken).ConfigureAwait(false);
            if (PrivateAbsolutePathPattern.IsMatch(content))
            {
                warnings.Add($"Private absolute path found in {relativeFile}.");
            }

            // Only markup and stylesheets have statically resolvable asset
            // references. JavaScript builds paths dynamically (template
            // literals, computed strings, minified tokens), so scanning it for
            // src=/url() produces false positives — check .js for private
            // paths and syntax below, but not for missing assets.
            if (extension is ".html" or ".htm" or ".css")
            {
                foreach (Match match in AssetReferencePattern.Matches(content))
                {
                    var reference = match.Groups["path"].Value.Trim();
                    if (string.IsNullOrWhiteSpace(reference) || ShouldIgnoreAssetReference(reference))
                    {
                        continue;
                    }

                    if (IsRemoteReference(reference))
                    {
                        warnings.Add($"Remote asset reference in {relativeFile}: {reference}");
                        continue;
                    }

                    if (Path.IsPathRooted(reference) || reference.Contains(':'))
                    {
                        warnings.Add($"Absolute asset reference in {relativeFile}: {reference}");
                        continue;
                    }

                    var referencePath = reference.Split('#')[0].Split('?')[0];
                    if (!IsSafeRelativePath(referencePath))
                    {
                        errors.Add($"Referenced asset path escapes the skin folder in {relativeFile}: {reference}");
                        continue;
                    }

                    var resolved = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(file)!, referencePath));
                    if (!resolved.StartsWith(skinDirectory.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)
                        || !File.Exists(resolved))
                    {
                        errors.Add($"Referenced asset does not exist in {relativeFile}: {reference}");
                    }
                }
            }

            if (extension == ".js")
            {
                var syntaxError = FindObviousJavaScriptSyntaxError(content);
                if (syntaxError is not null)
                {
                    errors.Add($"JavaScript syntax check failed in {relativeFile}: {syntaxError}");
                }
            }
        }
    }

    private static bool ShouldIgnoreAssetReference(string reference) =>
        reference.StartsWith('#')
        || reference.StartsWith("data:", StringComparison.OrdinalIgnoreCase)
        || reference.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase)
        || reference.StartsWith("javascript:", StringComparison.OrdinalIgnoreCase)
        || reference.StartsWith("about:", StringComparison.OrdinalIgnoreCase);

    private static bool IsRemoteReference(string reference) =>
        reference.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
        || reference.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
        || reference.StartsWith("//", StringComparison.Ordinal);

    /// <summary>
    /// Finds unbalanced brackets and unfinished strings, comments and templates. Not a parser: when in doubt it
    /// says nothing, because a false alarm keeps a working skin from loading.
    /// </summary>
    private static string? FindObviousJavaScriptSyntaxError(string content)
    {
        // '$' marks the ${ of a template literal, whose text continues after the matching }.
        var stack = new Stack<char>();
        var previous = '\0';
        var previousIndex = -1;

        for (var i = 0; i < content.Length; i++)
        {
            var current = content[i];
            var next = i + 1 < content.Length ? content[i + 1] : '\0';

            if (char.IsWhiteSpace(current))
            {
                continue;
            }

            if (current == '/' && next == '/')
            {
                i = content.AsSpan(i).IndexOfAny('\r', '\n') is var end and >= 0 ? i + end : content.Length;
                continue;
            }

            if (current == '/' && next == '*')
            {
                var end = content.IndexOf("*/", i + 2, StringComparison.Ordinal);
                if (end < 0)
                {
                    return "unterminated block comment";
                }

                i = end + 1;
                continue;
            }

            if (current is '"' or '\'')
            {
                i = SkipQuoted(content, i, current);
                if (i < 0)
                {
                    return "unterminated string literal";
                }
            }
            else if (current == '/' && StartsRegularExpression(content, previous, previousIndex))
            {
                i = SkipRegularExpression(content, i);
            }
            else if (current == '`' || (current == '}' && stack.TryPeek(out var open) && open == '$'))
            {
                if (current == '}')
                {
                    stack.Pop();
                }

                i = SkipTemplateText(content, i + 1);
                if (i < 0)
                {
                    return "unterminated string literal";
                }

                if (content[i] == '{')
                {
                    stack.Push('$');
                }
            }
            else if (current is '(' or '{' or '[')
            {
                stack.Push(current);
            }
            else if (current is ')' or '}' or ']')
            {
                if (stack.Count == 0)
                {
                    return $"unexpected '{current}'";
                }

                var opener = stack.Pop();
                if (!MatchesPair(opener, current))
                {
                    return $"expected '{ClosingFor(opener)}' before '{current}'";
                }
            }

            if (i < content.Length)
            {
                previous = content[i];
                previousIndex = i;
            }
        }

        return stack.Count == 0 ? null : $"missing '{ClosingFor(stack.Peek())}'";
    }

    /// <summary>Index of the closing quote, or -1 when the line ends first.</summary>
    private static int SkipQuoted(string content, int start, char quote)
    {
        for (var i = start + 1; i < content.Length; i++)
        {
            if (content[i] == '\\')
            {
                // A backslash before CRLF continues the string over both characters.
                i += i + 2 < content.Length && content[i + 1] == '\r' && content[i + 2] == '\n' ? 2 : 1;
            }
            else if (content[i] == quote)
            {
                return i;
            }
            else if (content[i] is '\r' or '\n')
            {
                return -1;
            }
        }

        return -1;
    }

    /// <summary>Index of the closing backtick or of the { in ${, or -1.</summary>
    private static int SkipTemplateText(string content, int start)
    {
        for (var i = start; i < content.Length; i++)
        {
            if (content[i] == '\\')
            {
                i++;
            }
            else if (content[i] == '`')
            {
                return i;
            }
            else if (content[i] == '$' && i + 1 < content.Length && content[i + 1] == '{')
            {
                return i + 1;
            }
        }

        return -1;
    }

    /// <summary>A slash divides after a value and starts a regular expression anywhere else.</summary>
    private static bool StartsRegularExpression(string content, char previous, int previousIndex)
    {
        if (previousIndex < 0)
        {
            return true;
        }

        if (previous is ')' or ']' or '}' or '"' or '\'' or '`')
        {
            return false;
        }

        if (!IsWordCharacter(previous))
        {
            return true;
        }

        var start = previousIndex;
        while (start > 0 && IsWordCharacter(content[start - 1]))
        {
            start--;
        }

        return content[start..(previousIndex + 1)] is "return" or "typeof" or "case" or "in" or "of" or "do" or "else"
            or "void" or "delete" or "throw" or "new" or "await" or "yield" or "instanceof";
    }

    private static bool IsWordCharacter(char character) => char.IsLetterOrDigit(character) || character is '_' or '$';

    /// <summary>Index of the closing slash, or the slash itself when this turns out not to be a regular expression.</summary>
    private static int SkipRegularExpression(string content, int start)
    {
        var inClass = false;
        for (var i = start + 1; i < content.Length && content[i] is not ('\r' or '\n'); i++)
        {
            switch (content[i])
            {
                case '\\': i++; break;
                case '[': inClass = true; break;
                case ']': inClass = false; break;
                case '/' when !inClass: return i;
            }
        }

        return start;
    }

    private static bool MatchesPair(char opener, char closer) =>
        (opener == '(' && closer == ')')
        || (opener == '{' && closer == '}')
        || (opener == '[' && closer == ']');

    private static char ClosingFor(char opener) =>
        opener switch
        {
            '(' => ')',
            '{' => '}',
            '[' => ']',
            '$' => '}',
            _ => '?'
        };
}
