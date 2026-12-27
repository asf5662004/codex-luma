using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

internal sealed record WindowsRelease(string Tag, string Notes, long Size, string Hash)
{
    const string Repo = "asf5662004/codex-luma";
    internal const string Latest = $"https://api.github.com/repos/{Repo}/releases/latest";
    internal string FileName => $"Codex-Luma-Windows-x64-{Tag}-Setup.exe";
    internal string DownloadUrl => $"https://github.com/{Repo}/releases/download/{Tag}/{FileName}";

    internal static WindowsRelease? Parse(string json, Version current)
    {
        using var doc = JsonDocument.Parse(json);
        var release = doc.RootElement;
        if (release.GetProperty("draft").GetBoolean() || release.GetProperty("prerelease").GetBoolean()) return null;
        var tag = release.GetProperty("tag_name").GetString() ?? "";
        if (!Regex.IsMatch(tag, @"\Av[0-9]+\.[0-9]+\.[0-9]+\z") || !Version.TryParse(tag[1..], out var version))
            throw new InvalidDataException();
        if (version <= current) return null;
        var notes = release.GetProperty("body").GetString() ?? "";
        notes = notes.Split("## 下载安装", 2)[0].Trim();
        if (notes.Length > 500) notes = notes[..500] + "…";
        var asset = release.GetProperty("assets").EnumerateArray().Single(a =>
            a.GetProperty("name").GetString() == $"Codex-Luma-Windows-x64-{tag}-Setup.exe");
        var size = asset.GetProperty("size").GetInt64();
        var digest = asset.GetProperty("digest").GetString() ?? "";
        if (size is <= 0 or > 512 * 1024 * 1024 || !Regex.IsMatch(digest, @"\Asha256:[a-fA-F0-9]{64}\z"))
            throw new InvalidDataException();
        return new(tag, notes, size, digest[7..]);
    }

    internal async Task CopyVerified(Stream source, Stream destination, IProgress<int> progress, CancellationToken token)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        var buffer = new byte[81920];
        long total = 0;
        int last = -1;
        int count;
        while ((count = await source.ReadAsync(buffer, token).ConfigureAwait(false)) > 0) {
            total += count;
            if (total > Size) throw new InvalidDataException();
            hash.AppendData(buffer, 0, count);
            await destination.WriteAsync(buffer.AsMemory(0, count), token).ConfigureAwait(false);
            int percent = (int)(total * 100 / Size);
            if (percent != last) progress.Report(last = percent);
        }
        if (total != Size || !Convert.ToHexString(hash.GetHashAndReset()).Equals(Hash, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException();
    }
}
