/**
 * The shapes the career-history routes answer with, as the client reads them. No Nuxt, no Vue
 * runtime.
 */
import type { MovementState, MovementType } from '../engine/types';

export const HISTORY_TAB = 'movements-history.history';

export type Audience = 'manager' | 'self' | 'hr';

export interface HistoryGroup {
  readonly code: string;
  readonly labelKey: string;
  readonly hidden: boolean;
  /** The group's value after the change in words; empty when hidden. */
  readonly label: readonly HistoryLabel[];
}

export type HistoryEntry
  = | {
    readonly source: 'movement';
    readonly id: string;
    readonly date: string;
    readonly type: MovementType;
    readonly state: MovementState;
    readonly reasonCode: string | null;
    readonly reasonClass: string | null;
    readonly corrected: boolean;
    readonly correction: boolean;
    readonly correctsMovementId: string | null;
    readonly groups: readonly HistoryGroup[];
    readonly migrated: false;
  }
  | {
    readonly source: 'contribution';
    readonly id: string;
    readonly contributor: string;
    readonly date: string;
    readonly titleKey: string;
    readonly params: Readonly<Record<string, string | number>>;
    readonly migrated: boolean;
  };

/** A piece of a period's words: a name the server already has, or a copy key with its parameters. */
export type HistoryLabel
  = | { readonly text: string }
    | { readonly money: { readonly amount: string; readonly currency: string } }
    | { readonly key: string; readonly params?: Readonly<Record<string, string | number>> };

/** One Timeline period of a fact group (`to` is the first day it no longer holds). */
export interface HistoryPeriod {
  readonly id: string;
  readonly from: string;
  readonly to: string | null;
  /** The viewer does not read the group's class: a placeholder with no words. */
  readonly hidden: boolean;
  readonly label: readonly HistoryLabel[];
  readonly movementId: string | null;
  readonly imported: boolean;
  readonly corrected: boolean;
}

/** One fact group of a relationship over time. */
export interface HistoryLane {
  readonly code: string;
  readonly labelKey: string;
  readonly hidden: boolean;
  readonly periods: readonly HistoryPeriod[];
}

export interface HistoryChapter {
  readonly relationshipId: string;
  readonly legalEntity: { readonly id: string; readonly name: string };
  readonly kind: 'employee' | 'intern' | 'officer' | 'contractor' | 'external_worker';
  readonly start: string;
  readonly end: string | null;
  readonly predecessorRelationshipId: string | null;
  readonly entries: readonly HistoryEntry[];
  /** One lane per fact group, with its periods. */
  readonly lanes: readonly HistoryLane[];
}

export interface CareerHistoryView {
  readonly audience: Audience;
  readonly includeAll: boolean;
  readonly chapters: readonly HistoryChapter[];
}

/** Where the history is read from: HR's Person Record, a manager's report page, or the person's own record. */
export type HistorySource
  = | { readonly view: 'hr'; readonly personId: string }
    | { readonly view: 'team'; readonly relationshipId: string }
    | { readonly view: 'self' };
