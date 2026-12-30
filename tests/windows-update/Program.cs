using System.Security.Cryptography;
using System.Text.Json;

static void Require(bool condition, string message) {
    if (!condition) throw new Exception(message);
}
static async Task Reject<T>(Func<Task> operation) where T : Exception {
    try { await operation(); } catch (T) { return; }
    throw new Exception($"Expected {typeof(T).Name}");
}
var old = new Version(0,6,2,0);
var bytes = "installer fixture"u8.ToArray();
var digest = "sha256:" + Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
string Json(string tag="v0.6.4", bool preview=false, bool draft=false, string? hash=null, string suffix="-Setup.exe") =>
    JsonSerializer.Serialize(new {tag_name=tag, draft, prerelease=preview, body="修复说明\n## 下载安装\n链接", assets=new[]{
        new {name=$"Codex-Luma-Windows-x64-{tag}{suffix}", digest=hash??digest, size=bytes.Length, browser_download_url="https://example.invalid/untrusted"}
    }});
var update = WindowsRelease.Parse(Json(),old)!;
Require(update.Notes=="修复说明" && update.DownloadUrl=="https://github.com/asf5662004/codex-luma/releases/download/v0.6.4/Codex-Luma-Windows-x64-v0.6.4-Setup.exe", "notes and fixed origin");
foreach (var json in new[]{Json("v0.6.2"),Json("v0.6.1"),Json(preview:true),Json(draft:true)})
    Require(WindowsRelease.Parse(json,old)==null,"ignored release");
Require(WindowsRelease.Parse(Json("v0.6.10"),new Version(0,6,9,0))!=null,"numeric order");
foreach (var json in new[]{Json("v0.6.4-beta"), Json(hash:"sha256:bad")})
    await Reject<InvalidDataException>(()=>Task.FromResult(WindowsRelease.Parse(json,old)));
await Reject<InvalidOperationException>(()=>Task.FromResult(WindowsRelease.Parse(Json(suffix:".zip"),old)));
var progress = new Progress<int>();
using var output = new MemoryStream();
await update.CopyVerified(new MemoryStream(bytes),output,progress,default);
Require(output.ToArray().SequenceEqual(bytes),"valid download");
foreach (byte[] broken in new byte[][] {bytes[..^1], [..bytes,0], new byte[bytes.Length]})
    await Reject<InvalidDataException>(()=>update.CopyVerified(new MemoryStream(broken),Stream.Null,progress,default));
await Reject<OperationCanceledException>(()=>update.CopyVerified(new MemoryStream(bytes),Stream.Null,progress,new CancellationToken(true)));
Console.WriteLine("Windows update version, release, download, integrity and cancellation checks passed");
if (args.Length==2) {
    var release = WindowsRelease.Parse(File.ReadAllText(args[0]),old)!;
    using var file = File.OpenRead(args[1]);
    await release.CopyVerified(file,Stream.Null,progress,default);
    Console.WriteLine($"Verified {release.FileName} ({file.Length} bytes)");
}

var clock = new DateTime(2026, 12, 30, 8, 0, 0, DateTimeKind.Utc);
var schedule = new UpdateSchedule();
schedule.Succeeded(clock.AddHours(-9), false);
schedule.Resume(clock);
Require(!schedule.Due(clock.AddSeconds(29)) && schedule.Due(clock.AddSeconds(30)), "wait for network even if overdue");
schedule.Begin(clock.AddSeconds(30));
schedule.Failed(clock.AddSeconds(31));
Require(!schedule.Due(clock.AddSeconds(330)) && schedule.Due(clock.AddSeconds(331)), "retry after five minutes");
schedule.Begin(clock.AddSeconds(331));
schedule.Failed(clock.AddSeconds(332));
Require(schedule.WakeAt == null && !schedule.Due(clock.AddMinutes(11)), "only one wake retry");
schedule.Succeeded(clock, false);
schedule.Resume(clock.AddSeconds(1799));
Require(schedule.WakeAt == null, "recent success");
schedule.Resume(clock.AddMinutes(30));
Require(schedule.WakeAt == clock.AddMinutes(30).AddSeconds(30), "30 minute boundary");
schedule.Resume(clock.AddMinutes(31));
Require(!schedule.Due(clock.AddMinutes(31)), "coalesce wakes");
schedule.Succeeded(clock.AddMinutes(31), false);
Require(schedule.WakeAt == null, "manual success cancels wake");
schedule.Succeeded(clock, true);
schedule.Resume(clock.AddHours(5));
Require(schedule.WakeAt == null && schedule.Due(clock.AddHours(6)), "respect later");
Console.WriteLine("Windows wake checks passed");
