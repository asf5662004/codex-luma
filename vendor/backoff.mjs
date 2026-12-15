export const DISCOVERY_BACKOFF = {
  initialMs: 100,
  factor: 1.6,
  /** Ceiling while an outage still looks like a reload. */
  ceilingMs: 500,
  /** After this much continuous failure, treat Codex as gone. */
  idleAfterMs: 10_000,
  idleCeilingMs: 5_000,
  /** And after this much, stop paying for polling almost entirely. */
  dormantAfterMs: 60_000,
  dormantCeilingMs: 30_000,
};

export function nextDiscoveryDelayMs(currentDelayMs, outageMs, config = DISCOVERY_BACKOFF) {
  const ceiling = outageMs >= config.dormantAfterMs
    ? config.dormantCeilingMs
    : outageMs >= config.idleAfterMs
      ? config.idleCeilingMs
      : config.ceilingMs;
  const base = Number.isFinite(currentDelayMs) && currentDelayMs > 0
    ? currentDelayMs
    : config.initialMs;
  return Math.min(ceiling, Math.round(base * config.factor));
}

/**
 * Log cadence follows the backoff instead of a fixed 2s, so a watcher left
 * running overnight against a closed Codex cannot fill `injector-error.log`.
 */
export function discoveryLogIntervalMs(delayMs, config = DISCOVERY_BACKOFF) {
  return Math.max(2000, Math.min(delayMs * 4, config.dormantCeilingMs * 2));
}
