import type { ContainerPoint, ContainerSeries } from '@sd/shared';
import Database from 'better-sqlite3';

export type ContainerRow = { key: string; label: string } & Omit<ContainerPoint, 'at'>;

interface StoredRow {
  at: number;
  key: string;
  label: string;
  cpu: number | null;
  memBytes: number | null;
  rxBps: number | null;
  txBps: number | null;
}

/** Per-container minute averages in metrics.db (its own connection next to MetricsHistory). */
export class ContainerHistory {
  private readonly db: Database.Database;
  private readonly insert: Database.Statement;
  private readonly select: Database.Statement;
  private readonly remove: Database.Statement;

  constructor(dbPath: string) {
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    // Two writers (metrics and containers) share this file.
    this.db.pragma('busy_timeout = 5000');
    this.db.exec(
      `CREATE TABLE IF NOT EXISTS container_metrics(
        at INTEGER, key TEXT, label TEXT, cpu REAL, mem INTEGER, rx REAL, tx REAL,
        PRIMARY KEY(at, key))`,
    );
    this.insert = this.db.prepare(
      'INSERT OR REPLACE INTO container_metrics(at, key, label, cpu, mem, rx, tx) VALUES (@at, @key, @label, @cpu, @mem, @rx, @tx)',
    );
    this.select = this.db.prepare(
      'SELECT at, key, label, cpu, mem AS memBytes, rx AS rxBps, tx AS txBps FROM container_metrics WHERE at >= ? ORDER BY key, at',
    );
    this.remove = this.db.prepare('DELETE FROM container_metrics WHERE at < ?');
  }

  record(at: number, rows: ContainerRow[]): void {
    const write = this.db.transaction((batch: ContainerRow[]) => {
      for (const r of batch) {
        this.insert.run({
          at,
          key: r.key,
          label: r.label,
          cpu: r.cpu,
          mem: r.memBytes === null ? null : Math.round(r.memBytes),
          rx: r.rxBps,
          tx: r.txBps,
        });
      }
    });
    write(rows);
  }

  /** Series with points `at >= ms`: keys sorted alphabetically, points oldest first. */
  since(ms: number): ContainerSeries[] {
    const series = new Map<string, ContainerSeries>();
    for (const r of this.select.all(ms) as StoredRow[]) {
      let s = series.get(r.key);
      if (!s) series.set(r.key, (s = { key: r.key, label: r.label, points: [] }));
      s.label = r.label;
      s.points.push({
        at: r.at,
        cpu: r.cpu,
        memBytes: r.memBytes,
        rxBps: r.rxBps,
        txBps: r.txBps,
      });
    }
    return [...series.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  /** Deletes points with `at < olderThanMs`. */
  prune(olderThanMs: number): void {
    this.remove.run(olderThanMs);
  }

  close(): void {
    this.db.close();
  }
}
