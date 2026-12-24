/**
 * The shapes the Spaces routes answer, mirrored for the client. Kept in step with
 * `server/areas/intranet/spaces/spaces.ts`.
 */
import type { PersonLabel } from '../publications/types';

export type SpaceKind = 'company' | 'rule_bound' | 'community' | 'representatives_board' | 'welcome';
export type SpaceState = 'active' | 'orphaned' | 'archived';

export interface SpaceView {
  readonly id: string;
  readonly kind: SpaceKind;
  readonly name: string;
  readonly builtIn: boolean;
  readonly description: string | null;
  readonly state: SpaceState;
  readonly boundUnit: { readonly id: string; readonly name: string | null } | null;
  readonly audienceVersion: string | null;
  readonly owners: readonly PersonLabel[];
  readonly canAnnounce: boolean;
  readonly version: number;
  readonly joinMode: 'open' | 'closed' | null;
  readonly membership: 'member' | 'requested' | 'invited' | 'removed' | null;
  readonly canRead: boolean;
  readonly canManage: boolean;
  readonly members: readonly PersonLabel[] | null;
  readonly requests: readonly PersonLabel[];
  readonly showMembers: boolean;
}

export interface SpaceInput {
  readonly name: string;
  readonly description?: string | null;
  readonly boundUnitId?: string | null;
  readonly audience?: unknown;
}
