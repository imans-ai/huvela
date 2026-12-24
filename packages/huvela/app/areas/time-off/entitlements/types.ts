/**
 * The response shapes of the balance routes, mirrored for the client (never imported from
 * `server/`). Quantities are exact decimal strings in the lot's unit.
 */
import type { TypeName } from '../types';

export type Unit = 'calendar_days' | 'working_days' | 'hours';

export type LotState = 'accruing' | 'vested' | 'forfeited' | 'expired' | 'closed' | 'needs_review';

export interface LotView {
  readonly id: string;
  readonly key: string;
  readonly source: 'policy' | 'regime' | 'opening' | 'manual';
  readonly earnFrom: string;
  readonly earnTo: string;
  readonly availableFrom: string;
  readonly useBy: string | null;
  readonly expiresOn: string | null;
  readonly deadline: string | null;
  readonly state: LotState;
  readonly stateReasonKey: string | null;
  readonly unit: Unit;
  readonly earned: string;
  readonly taken: string;
  readonly scheduled: string;
  readonly sold: string;
  readonly expired: string;
  readonly reserved: string;
  readonly balance: string;
  readonly available: string;
  readonly estimate: boolean;
}

export interface TypeBalanceView {
  readonly absenceTypeCode: string;
  readonly name: TypeName | null;
  readonly category: string | null;
  readonly unit: Unit | null;
  readonly status: 'known' | 'unknown' | 'unsupported';
  readonly lots: readonly LotView[];
  readonly total: { readonly earned: string; readonly taken: string; readonly scheduled: string; readonly sold: string; readonly expired: string; readonly reserved: string; readonly available: string };
  readonly nextDeadline: { readonly on: string; readonly quantity: string } | null;
}
