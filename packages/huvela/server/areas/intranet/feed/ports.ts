/**
 * Ports declared by operation group `feed` of the `intranet` area (pack ports, ports other modules
 * implement, registries). Re-exported by the area's `ports.ts`.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant, LocalDate } from '../../../kernel/time';

export interface FeedEntrySource {
  readonly kind: string;
  readonly reference: Id;
  readonly sourceRevision: number;
  readonly publishedAt: Instant;
  readonly expiresAt?: Instant | null;
  readonly audienceVersionId?: Id | null;
}

export interface FeedRendition {
  readonly id: Id;
  readonly title: string;
  readonly summary?: string;
  readonly href?: string;
}

export interface FeedEntryKind {
  readonly kind: string;
  readonly render: (ctx: OperationContext, refs: readonly Id[]) => Promise<readonly FeedRendition[]>;
  /** Authoritative inventory, including withdrawal tombstones, for projection repair. */
  readonly rebuild?: (ctx: OperationContext) => Promise<readonly (Omit<FeedEntrySource, 'kind'> & { withdrawnAt?: Instant })[]>;
}

export interface FeedHighlight {
  readonly id: string;
  readonly title: string;
  readonly labelKey: string;
  readonly date: LocalDate;
}
