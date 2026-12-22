using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.Json.Nodes;
using DesktopHtml.Core.Backups;
using DesktopHtml.Core.Serialization;

namespace DesktopHtml.Core.Storage;

/// <summary>
/// Per-skin key/value storage in a single storage.json. Every monitor running
/// a skin shares one in-memory copy guarded by one lock, so concurrent writes
/// cannot overwrite each other and reads do not touch the disk. Values are kept
/// as raw UTF-8 rather than a DOM: skins cache images here, and reading one key
/// should not mean parsing megabytes. Edits made by other processes are noticed
/// by file stamp.
/// </summary>
public sealed class SkinStorageService
{
    private static readonly ConcurrentDictionary<string, Store> Stores = new(StringComparer.OrdinalIgnoreCase);

    private readonly AppPaths _paths;
    private readonly BackupService? _backupService;

    public SkinStorageService(AppPaths paths, BackupService? backupService = null)
    {
        _paths = paths;
        _backupService = backupService;
    }

    public async Task<JsonNode?> GetAsync(string skinId, string key, CancellationToken cancellationToken = default) =>
        await GetRawAsync(skinId, key, cancellationToken).ConfigureAwait(false) is { } raw
            ? JsonNode.Parse(raw.Utf8.Span)
            : null;

    /// <summary>The stored JSON text for a key, unparsed, or null when it is missing.</summary>
    public Task<RawJson?> GetRawAsync(string skinId, string key, CancellationToken cancellationToken = default) =>
        GetStore(skinId).ReadAsync(
            values => values.TryGetValue(key, out var raw) ? new RawJson(raw) : null,
            cancellationToken);

    public Task SetAsync(string skinId, string key, JsonNode? value, CancellationToken cancellationToken = default)
    {
        var raw = value is null ? "null"u8.ToArray() : JsonSerializer.SerializeToUtf8Bytes(value, Json.Info<JsonNode>());
        return GetStore(skinId).UpdateAsync(values => values[key] = raw, cancellationToken);
    }

    public Task RemoveAsync(string skinId, string key, CancellationToken cancellationToken = default) =>
        GetStore(skinId).UpdateAsync(values => values.Remove(key), cancellationToken);

    public async Task ClearAsync(string skinId, CancellationToken cancellationToken = default)
    {
        if (_backupService is not null && File.Exists(GetStorageFile(skinId)))
        {
            await _backupService.CreateStorageBackupAsync(skinId, "storage-clear", cancellationToken)
                .ConfigureAwait(false);
        }

        await GetStore(skinId).UpdateAsync(values => values.Clear(), cancellationToken).ConfigureAwait(false);
    }

    public Task<JsonObject> GetAllAsync(string skinId, CancellationToken cancellationToken = default) =>
        GetStore(skinId).ReadAsync(
            values =>
            {
                var result = new JsonObject();
                foreach (var (key, raw) in values)
                {
                    result[key] = JsonNode.Parse(raw);
                }

                return result;
            },
            cancellationToken);

    private Store GetStore(string skinId) =>
        Stores.GetOrAdd(Path.GetFullPath(GetStorageFile(skinId)), static file => new Store(file));

    private string GetStorageFile(string skinId) =>
        Path.Combine(_paths.StorageDirectory, skinId, "storage.json");

    private sealed class Store(string file)
    {
        private readonly SemaphoreSlim _gate = new(1, 1);
        private Dictionary<string, byte[]> _values = new(StringComparer.Ordinal);
        private (DateTime WriteTimeUtc, long Length)? _stamp;

        public async Task<T> ReadAsync<T>(Func<Dictionary<string, byte[]>, T> read, CancellationToken cancellationToken)
        {
            await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
            try
            {
                await LoadIfChangedAsync(cancellationToken).ConfigureAwait(false);
                return read(_values);
            }
            finally
            {
                _gate.Release();
            }
        }

        public async Task UpdateAsync(Action<Dictionary<string, byte[]>> update, CancellationToken cancellationToken)
        {
            await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
            try
            {
                await LoadIfChangedAsync(cancellationToken).ConfigureAwait(false);
                // Applied to a copy so a failed save never leaves memory ahead of the disk.
                var updated = new Dictionary<string, byte[]>(_values, StringComparer.Ordinal);
                update(updated);
                await SaveAsync(updated, cancellationToken).ConfigureAwait(false);
                _values = updated;
                _stamp = ReadStamp();
            }
            finally
            {
                _gate.Release();
            }
        }

        private (DateTime, long)? ReadStamp()
        {
            var info = new FileInfo(file);
            return info.Exists ? (info.LastWriteTimeUtc, info.Length) : null;
        }

        private async Task LoadIfChangedAsync(CancellationToken cancellationToken)
        {
            var stamp = ReadStamp();
            if (stamp == _stamp)
            {
                return;
            }

            var values = new Dictionary<string, byte[]>(StringComparer.Ordinal);
            if (stamp is not null)
            {
                byte[] bytes;
                await using (var stream = new FileStream(
                    file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 4096, useAsync: true))
                {
                    bytes = new byte[stream.Length];
                    await stream.ReadExactlyAsync(bytes, cancellationToken).ConfigureAwait(false);
                }

                Parse(bytes, values);
            }

            _values = values;
            _stamp = stamp;
        }

        private static void Parse(ReadOnlySpan<byte> bytes, Dictionary<string, byte[]> values)
        {
            var bom = "\uFEFF"u8;
            if (bytes.StartsWith(bom))
            {
                bytes = bytes[bom.Length..];
            }

            var reader = new Utf8JsonReader(bytes);
            if (!reader.Read() || reader.TokenType != JsonTokenType.StartObject)
            {
                return;
            }

            while (reader.Read() && reader.TokenType == JsonTokenType.PropertyName)
            {
                var key = reader.GetString()!;
                reader.Read();
                var start = (int)reader.TokenStartIndex;
                reader.Skip();
                values[key] = bytes[start..(int)reader.BytesConsumed].ToArray();
            }
        }

        private async Task SaveAsync(Dictionary<string, byte[]> values, CancellationToken cancellationToken)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            var tempFile = $"{file}.{Guid.NewGuid():N}.tmp";
            try
            {
                await using (var stream = File.Create(tempFile))
                await using (var writer = new Utf8JsonWriter(stream, new JsonWriterOptions { Indented = true }))
                {
                    writer.WriteStartObject();
                    foreach (var (key, raw) in values)
                    {
                        writer.WritePropertyName(key);
                        writer.WriteRawValue(raw, skipInputValidation: true);
                    }

                    writer.WriteEndObject();
                }

                // Readers outside this process (backup, antivirus, sync) can hold
                // the file briefly; giving up here would silently lose the write.
                for (var attempt = 0; ; attempt++)
                {
                    try
                    {
                        File.Move(tempFile, file, overwrite: true);
                        return;
                    }
                    catch (Exception ex) when (attempt < 8 && ex is IOException or UnauthorizedAccessException)
                    {
                        await Task.Delay(20 * (attempt + 1), cancellationToken).ConfigureAwait(false);
                    }
                }
            }
            catch
            {
                File.Delete(tempFile);
                throw;
            }
        }
    }
}
