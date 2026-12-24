import type { OperationContext } from '../../../kernel/http';
import type { LocalDate } from '../../../kernel/time';

export interface EventWindow {
  readonly from: LocalDate;
  readonly to: LocalDate;
}

export interface SourceEntry {
  readonly id: string;
  readonly date: LocalDate;
  readonly title: string;
  readonly labelKey?: string;
  readonly location?: string;
}

/** Sources must apply their own viewer-specific access before returning entries. */
export interface EventSource {
  readonly key: string;
  readonly labelKey: string;
  entries(ctx: OperationContext, window: EventWindow): Promise<readonly SourceEntry[]>;
}

const sources = new Map<string, EventSource>();

export function registerEventSource(source: EventSource): () => void {
  if (source.key === 'intranet.events' || sources.has(source.key)) throw new Error(`Duplicate Event Source: ${source.key}`);
  sources.set(source.key, source);
  return () => {
    sources.delete(source.key);
  };
}

export const eventSources = () => [...sources.values()];
