// Used only on the launcher UI thread. A wake check has priority over an overdue poll.
internal sealed class UpdateSchedule
{
    DateTime lastSuccess, deferredUntil;
    public DateTime NextCheck { get; private set; }
    public DateTime? WakeAt { get; private set; }
    bool retry;

    public void Resume(DateTime now)
    {
        if (now < deferredUntil || now - lastSuccess < TimeSpan.FromMinutes(30)) return;
        WakeAt = now.AddSeconds(30);
        retry = false;
    }

    public bool Due(DateTime now) => now >= (WakeAt ?? NextCheck);

    public void Begin(DateTime now) => NextCheck = now.AddMinutes(30);

    public void Failed(DateTime now)
    {
        if (WakeAt == null) return;
        WakeAt = retry ? null : now.AddMinutes(5);
        retry = true;
    }

    public void Succeeded(DateTime now, bool offered)
    {
        lastSuccess = now;
        WakeAt = null;
        NextCheck = now.AddHours(6);
        deferredUntil = offered ? NextCheck : default;
    }
}
