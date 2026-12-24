/**
 * The response shapes of the termination worklist's routes, mirrored for the client (never imported
 * from `server/`).
 */
import type { TypeName } from '../../types';

export type TerminationAction = 'cancelled' | 'truncated' | 'withdrawn';
export type TerminationEffectState = 'applied' | 'blocked' | 'restorable' | 'restored' | 'dismissed';

export interface TerminationEffect {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName: string;
  readonly subjectKind: 'absence' | 'request';
  readonly subjectId: string;
  readonly action: TerminationAction;
  readonly state: TerminationEffectState;
  readonly lastDay: string | null;
  readonly previousStartsOn: string | null;
  readonly previousEndsOn: string | null;
  readonly type: TypeName | null;
  readonly version: number;
}

export interface TerminationWorklist {
  readonly items: readonly TerminationEffect[];
}

export interface TerminationEffectResult {
  readonly id: string;
  readonly state: TerminationEffectState;
  readonly version: number;
  readonly absenceId: string | null;
}
