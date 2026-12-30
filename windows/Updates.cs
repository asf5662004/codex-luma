using System.Diagnostics;
using System.Net;
using System.Security.Cryptography;

sealed partial class Launcher
{
    readonly CancellationTokenSource updateLifetime = new();
    bool updating, manualCheck;
    (string Path, string Hash)? pendingInstaller;
    readonly UpdateSchedule schedule = new();
    readonly System.Windows.Forms.Timer wakeTimer = new();

    protected override void WndProc(ref Message message)
    {
        const int WM_POWERBROADCAST = 0x218, PBT_APMRESUMEAUTOMATIC = 0x12;
        base.WndProc(ref message);
        if (message.Msg == WM_POWERBROADCAST && message.WParam == PBT_APMRESUMEAUTOMATIC && !quitting) {
            schedule.Resume(DateTime.UtcNow);
            ArmWakeTimer();
        }
    }

    void ArmWakeTimer()
    {
        if (quitting || updateLifetime.IsCancellationRequested) return;
        wakeTimer.Stop();
        if (schedule.WakeAt is not DateTime due) return;
        wakeTimer.Interval = Math.Max(1000, (int)Math.Ceiling((due - DateTime.UtcNow).TotalMilliseconds));
        wakeTimer.Start();
    }

    static readonly Version CurrentVersion = typeof(Launcher).Assembly.GetName().Version!;

    async Task ScheduleUpdates()
    {
        wakeTimer.Tick += async (_, _) => {
            wakeTimer.Stop();
            if (schedule.Due(DateTime.UtcNow)) await CheckUpdates(background: true);
            ArmWakeTimer();
        };
        FormClosed += (_, _) => wakeTimer.Dispose();
        try {
            await Task.Delay(TimeSpan.FromSeconds(8), updateLifetime.Token);
            while (!quitting) {
                if (schedule.WakeAt == null && schedule.Due(DateTime.UtcNow)) await CheckUpdates(background: true);
                await Task.Delay(TimeSpan.FromMinutes(1), updateLifetime.Token);
            }
        } catch (OperationCanceledException) { }
    }

    async Task CheckUpdates(bool background = false)
    {
        if (quitting || updateLifetime.IsCancellationRequested) return;
        if (updating) { if (!background) manualCheck = true; return; }
        if (background && (switching || managing || !start.Enabled || !Enabled)) return;
        schedule.Begin(DateTime.UtcNow);
        updating = true;
        manualCheck = !background;
        try {
            using var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) {
                Timeout = TimeSpan.FromSeconds(12), MaxResponseContentBufferSize = 2097152
            };
            http.DefaultRequestHeaders.UserAgent.ParseAdd($"Codex-Luma-Windows/{CurrentVersion.ToString(3)}");
            var json = await http.GetStringAsync(WindowsRelease.Latest, updateLifetime.Token);
            var release = WindowsRelease.Parse(json, CurrentVersion);
            if (quitting || IsDisposed) return;
            if (release == null) {
                schedule.Succeeded(DateTime.UtcNow, offered: false);
                if (manualCheck) MessageBox.Show(Localization.TextFor("当前已是最新正式版。"), "Codex Luma");
                return;
            }
            if (switching || managing || !start.Enabled || !Enabled) {
                if (manualCheck) MessageBox.Show(Localization.TextFor("请等待当前启动或账号操作完成后再检查更新。"), "Codex Luma");
                return;
            }
            schedule.Succeeded(DateTime.UtcNow, offered: true);
            if (OfferUpdate(release) && !quitting && !IsDisposed) DownloadUpdate(release);
        } catch (Exception ex) {
            schedule.Failed(DateTime.UtcNow);
            if (manualCheck && !quitting && !IsDisposed) {
                var reason = ex is HttpRequestException { StatusCode: HttpStatusCode.Forbidden or HttpStatusCode.TooManyRequests }
                    ? Localization.TextFor("GitHub 暂时拒绝请求或已限流。") : Localization.TextFor("无法连接 GitHub 或未找到可校验的 Windows 安装包。");
                MessageBox.Show(reason + Localization.TextFor("请稍后重试。"), "Codex Luma");
            }
            return;
        } finally { updating = false; ArmWakeTimer(); }
    }

    static bool OfferUpdate(WindowsRelease release)
    {
        using var dialog = new Form { Text = Localization.TextFor("Codex Luma · 发现新版本"), Icon = Brand.App,
            StartPosition = FormStartPosition.CenterScreen, ClientSize = new Size(500, 332),
            FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false };
        var title = new Label { Text = $"Windows v{CurrentVersion.ToString(3)} → {release.Tag}　（{release.Size / 1048576.0:F1} MB）" };
        title.SetBounds(20, 16, 460, 26);
        var notes = new TextBox { Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical,
            Text = release.Notes.ReplaceLineEndings(), TabStop = false };
        notes.SetBounds(20, 48, 460, 146);
        var info = new Label { Text = Localization.TextFor("请先保存工作。下载并校验成功后将退出 Luma，打开未签名的 Windows 安装向导。安装完成后自动打开 Luma，Codex 保持运行。") };
        info.SetBounds(20, 208, 460, 66);
        var later = new Button { Text = Localization.TextFor("稍后提醒"), DialogResult = DialogResult.Cancel };
        later.SetBounds(230, 280, 115, 36);
        var install = new Button { Text = Localization.TextFor("立即更新"), DialogResult = DialogResult.OK };
        install.SetBounds(355, 280, 125, 36);
        dialog.Controls.AddRange([title, notes, info, later, install]);
        dialog.CancelButton = later;
        return dialog.ShowDialog() == DialogResult.OK;
    }

    void DownloadUpdate(WindowsRelease release)
    {
        using var cancel = CancellationTokenSource.CreateLinkedTokenSource(updateLifetime.Token);
        using var dialog = new Form { Text = string.Format(Localization.TextFor("正在下载并校验 {0}"),release.Tag), Icon = Brand.App,
            StartPosition = FormStartPosition.CenterScreen, ClientSize = new Size(400, 110),
            FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false };
        var bar = new ProgressBar(); bar.SetBounds(20, 18, 360, 24);
        var stop = new Button { Text = Localization.TextFor("取消下载") }; stop.SetBounds(270, 58, 110, 34);
        dialog.Controls.AddRange([bar, stop]);
        stop.Click += (_, _) => cancel.Cancel();
        bool finished = false;
        dialog.FormClosing += (_, e) => { if (!finished && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; cancel.Cancel(); } };
        dialog.Shown += async (_, _) => {
            string? folder = null;
            try {
                folder = Directory.CreateTempSubdirectory("CodexLuma-").FullName;
                var path = Path.Combine(folder, release.FileName);
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancel.Token);
                timeout.CancelAfter(TimeSpan.FromMinutes(10));
                using var http = new HttpClient();
                using var source = await http.GetStreamAsync(release.DownloadUrl, timeout.Token);
                await using (var file = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, true)) {
                    await release.CopyVerified(source, file, new Progress<int>(n => { if (!bar.IsDisposed) bar.Value = n; }), timeout.Token);
                }
                timeout.Token.ThrowIfCancellationRequested();
                // Preserve Windows security prompts for the downloaded executable.
                File.WriteAllText(path + ":Zone.Identifier", "[ZoneTransfer]\r\nZoneId=3\r\n");
                pendingInstaller = (path, release.Hash);
            } catch {
                if (folder != null) try { Directory.Delete(folder, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
                if (!cancel.IsCancellationRequested) MessageBox.Show(dialog, Localization.TextFor("下载或校验失败，未运行安装程序。请重新检查更新。"), "Codex Luma");
            } finally { finished = true; dialog.Close(); }
        };
        dialog.ShowDialog();
        if (pendingInstaller != null) Quit();
    }

    internal void RunPendingInstaller()
    {
        if (pendingInstaller is not { } installer) return;
        try {
            // Hold a read lock through launch so the file cannot change after verification.
            using var file = File.OpenRead(installer.Path);
            if (!Convert.ToHexString(SHA256.HashData(file)).Equals(installer.Hash, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException();
            using var setup = Process.Start(new ProcessStartInfo(installer.Path, "/LUMAUPDATE=1 /NORESTART") { UseShellExecute = true });
            if (setup == null) throw new InvalidOperationException();
        } catch { MessageBox.Show(Localization.TextFor("安装向导未启动。请重新打开原版 Luma 后检查更新。"), "Codex Luma"); }
    }
}
