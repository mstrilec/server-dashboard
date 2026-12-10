import { readFile, stat } from 'node:fs/promises';
import type { SmartHealth, SmartReport } from '@sd/shared';

type Readable = Extract<SmartReport, { readable: true }>;

const UNREADABLE: SmartReport = {
  configured: true,
  readable: false,
  error: 'звіт не читається',
};
const STALE_MS = 3 * 3600_000;
/** NVMe "data units" are thousands of 512-byte blocks. */
const DATA_UNIT_BYTES = 512_000;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export function healthOf(r: Omit<Readable, 'health'>): SmartHealth {
  if (r.criticalWarning !== 0 || r.availableSpare <= r.spareThreshold) return 'bad';
  if (r.wearPercent >= 80 || r.availableSpare < r.spareThreshold + 10 || r.mediaErrors > 0)
    return 'warn';
  return 'good';
}

/** Never throws: a half-written, invalid or NVMe-less file is just «не читається». */
export function parseSmart(raw: string, mtimeMs: number, now: number): SmartReport {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return UNREADABLE;
  }
  if (!isObj(json) || !isObj(json.nvme_smart_health_information_log)) return UNREADABLE;
  const log = json.nvme_smart_health_information_log;

  const wearPercent = num(log.percentage_used);
  const powerOnHours = num(log.power_on_hours);
  const availableSpare = num(log.available_spare);
  const spareThreshold = num(log.available_spare_threshold);
  const mediaErrors = num(log.media_errors);
  const criticalWarning = num(log.critical_warning);
  const unsafeShutdowns = num(log.unsafe_shutdowns);
  const unitsWritten = num(log.data_units_written);
  if (
    wearPercent === null ||
    powerOnHours === null ||
    availableSpare === null ||
    spareThreshold === null ||
    mediaErrors === null ||
    criticalWarning === null ||
    unsafeShutdowns === null ||
    unitsWritten === null
  )
    return UNREADABLE;

  const localTime = isObj(json.local_time) ? num(json.local_time.time_t) : null;
  const checkedAt = localTime !== null ? localTime * 1000 : mtimeMs;
  const base = {
    configured: true as const,
    readable: true as const,
    stale: now - checkedAt > STALE_MS,
    checkedAt,
    model: str(json.model_name) ?? '—',
    firmware: str(json.firmware_version) ?? '—',
    wearPercent,
    powerOnHours,
    temperatureC: num(log.temperature),
    availableSpare,
    spareThreshold,
    mediaErrors,
    criticalWarning,
    unsafeShutdowns,
    writtenBytes: unitsWritten * DATA_UNIT_BYTES,
  };
  return { ...base, health: healthOf(base) };
}

type Last =
  { kind: 'missing' } | { kind: 'error' } | { kind: 'file'; raw: string; mtimeMs: number };

/** Re-reads the host's smartctl dump every few minutes; `report()` is a cheap getter. */
export class SmartService {
  private last: Last = { kind: 'missing' };
  private timer: NodeJS.Timeout | undefined;
  private readonly intervalMs: number;
  private readonly now: () => number;

  constructor(
    private readonly path: string,
    opts: { intervalMs?: number; now?: () => number } = {},
  ) {
    this.intervalMs = opts.intervalMs ?? 300_000;
    this.now = opts.now ?? Date.now;
  }

  start(): void {
    if (this.timer) return;
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), this.intervalMs);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  async refresh(): Promise<void> {
    try {
      const [raw, st] = await Promise.all([readFile(this.path, 'utf8'), stat(this.path)]);
      this.last = { kind: 'file', raw, mtimeMs: st.mtimeMs };
    } catch (err) {
      this.last =
        (err as NodeJS.ErrnoException).code === 'ENOENT' ? { kind: 'missing' } : { kind: 'error' };
    }
  }

  report(): SmartReport {
    switch (this.last.kind) {
      case 'missing':
        return { configured: false };
      case 'error':
        return UNREADABLE;
      case 'file':
        return parseSmart(this.last.raw, this.last.mtimeMs, this.now());
    }
  }
}
