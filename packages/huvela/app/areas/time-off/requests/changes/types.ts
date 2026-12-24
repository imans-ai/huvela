/**
 * The response shapes of the change routes, mirrored for the client (never imported from
 * `server/`).
 */
import type { RequestState } from '../types';

export interface ChangePeriodView {
  readonly startsOn: string;
  readonly endsOn: string;
  readonly dayPart: string;
}

export type ChangeKind = 'amendment' | 'cancellation';

export interface ChangeView {
  readonly id: string;
  readonly number: string;
  readonly kind: ChangeKind;
  readonly state: RequestState;
  readonly note: string | null;
  readonly quantity: string | null;
  readonly periods: readonly ChangePeriodView[];
  readonly approvalCaseId: string | null;
  readonly version: number;
}

export interface RequestChangesView {
  readonly requestId: string;
  readonly periods: readonly ChangePeriodView[];
  readonly from: string | null;
  readonly to: string | null;
  readonly waiting: boolean;
  readonly changeable: boolean;
  readonly version: number;
  readonly items: readonly ChangeView[];
}

export interface ChangeResult {
  readonly id: string;
  readonly number: string;
  readonly kind: 'request' | ChangeKind | 'notice' | 'proposal';
  readonly state: RequestState;
  readonly version: number;
  readonly originalRequestId: string | null;
}

export type ChangeLens = 'self' | 'team' | 'hr';
