import type { OperationContext } from '../http';
import type { Id } from '../ids';
import type { Instant, LocalDate } from '../time';
import type { Timeline, TimelineReading } from '../timeline';

/** Shared database inputs of one rule calculation. Each source still decides per date. */
export class SourceReads {
  private readonly pending = new Map<string, Promise<unknown>>();

  constructor(private readonly ctx: OperationContext) {}

  once<T>(key: readonly string[], read: () => Promise<T>): Promise<T> {
    const cacheKey = JSON.stringify(key);
    const found = this.pending.get(cacheKey);
    if (found) return found as Promise<T>;
    const pending = read();
    this.pending.set(cacheKey, pending);
    return pending;
  }

  async at<V, I>(timeline: Timeline<V, I>, subjectId: Id, date: LocalDate, asKnownAt: Instant | null): Promise<TimelineReading<V>> {
    const history = await this.once(['timeline', timeline.name, subjectId, asKnownAt ?? ''], () =>
      timeline.history(this.ctx, { subjectId, asKnownAt: asKnownAt ?? undefined }));
    const row = history.rows.find(row => row.from <= date && (row.to === null || row.to > date));
    return row
      ? { state: 'known', timeline: timeline.name, subjectId, ...row }
      : { state: 'unknown', timeline: timeline.name, subjectId, knownFrom: history.knownFrom };
  }
}
