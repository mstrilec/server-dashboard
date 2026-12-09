import type { MetricsPoint } from '@sd/shared';
import Database from 'better-sqlite3';

export class MetricsHistory {
  private readonly db: Database.Database;
  private readonly insert: Database.Statement;
  private readonly select: Database.Statement;
  private readonly remove: Database.Statement;

  constructor(dbPath: string) {
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(
      `CREATE TABLE IF NOT EXISTS metrics(
        at INTEGER PRIMARY KEY, cpu REAL, mem INTEGER, temp REAL, rx REAL, tx REAL)`,
    );
    this.insert = this.db.prepare(
      'INSERT OR REPLACE INTO metrics(at, cpu, mem, temp, rx, tx) VALUES (@at, @cpu, @mem, @temp, @rx, @tx)',
    );
    this.select = this.db.prepare(
      'SELECT at, cpu, mem AS memUsedBytes, temp AS tempC, rx AS rxBps, tx AS txBps FROM metrics WHERE at >= ? ORDER BY at',
    );
    this.remove = this.db.prepare('DELETE FROM metrics WHERE at < ?');
  }

  record(p: MetricsPoint): void {
    this.insert.run({
      at: p.at,
      cpu: p.cpu,
      mem: Math.round(p.memUsedBytes),
      temp: p.tempC,
      rx: p.rxBps,
      tx: p.txBps,
    });
  }

  /** Points with `at >= ms` (epoch millis), oldest first. */
  since(ms: number): MetricsPoint[] {
    return this.select.all(ms) as MetricsPoint[];
  }

  /** Deletes points with `at < olderThanMs`. */
  prune(olderThanMs: number): void {
    this.remove.run(olderThanMs);
  }

  close(): void {
    this.db.close();
  }
}
