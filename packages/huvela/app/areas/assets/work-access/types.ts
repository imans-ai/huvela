/**
 * The shapes the work-access routes answer, mirrored for the client. Keep in step with
 * `server/areas/assets/work-access`.
 */
import type { HolderCard } from '../equipment/types';

export const WORK_ACCESS_STATES = ['requested', 'approved', 'active', 'removal_requested', 'removed', 'removal_failed', 'rejected', 'cancelled'] as const;
export type WorkAccessState = (typeof WORK_ACCESS_STATES)[number];
export const APPROVALS = ['none', 'line_manager', 'resource_owner', 'both'] as const;
export type Approval = (typeof APPROVALS)[number];
export const RESOURCE_KINDS = ['email', 'application', 'vpn', 'drive', 'door_group', 'card', 'other'] as const;

export interface ResourceLevel {
  readonly code: string;
  readonly label: string;
}

export interface WorkResourceRow {
  readonly id: string;
  readonly name: string;
  readonly kind: (typeof RESOURCE_KINDS)[number];
  readonly levels: readonly ResourceLevel[];
  readonly approval: Approval;
  readonly ownerPersonId: string | null;
  readonly custodianPersonId: string | null;
  readonly reviewIntervalDays: number | null;
  readonly provisionerKey: string;
  readonly legalEntityIds: readonly string[];
  readonly active: boolean;
  readonly version: number;
}

export interface WorkAccessRow {
  readonly id: string;
  readonly relationshipId: string;
  readonly holder: HolderCard | null;
  readonly workResourceId: string;
  readonly resourceName: string;
  readonly resourceKind: string;
  readonly level: string;
  readonly levelLabel: string;
  readonly accountIdentifier: string | null;
  readonly state: WorkAccessState;
  readonly ownerApproval: 'not_needed' | 'pending' | 'approved' | 'rejected';
  readonly managerApproved: boolean;
  readonly requestedAt: string;
  readonly activatedAt: string | null;
  readonly removeAt: string | null;
  readonly removalLate: boolean;
  readonly removalConfirmedAt: string | null;
  readonly removalFailedAt: string | null;
  readonly failureNote: string | null;
  readonly nextReviewOn: string | null;
  readonly sharedAccount: boolean;
  readonly claimedBy: string | null;
  readonly version: number;
}

export interface ReviewRow {
  readonly id: string;
  readonly accessId: string;
  readonly holder: HolderCard | null;
  readonly resourceName: string;
  readonly levelLabel: string;
  readonly dueOn: string;
  readonly overdue: boolean;
  readonly escalated: boolean;
  readonly state: 'open' | 'kept' | 'removal_requested';
  readonly version: number;
}

export interface AccessQueue {
  readonly toGrant: readonly WorkAccessRow[];
  readonly awaitingApproval: readonly WorkAccessRow[];
  readonly removalsDue: readonly WorkAccessRow[];
  readonly removalsScheduled: readonly WorkAccessRow[];
  readonly removalsFailed: readonly WorkAccessRow[];
  readonly reviewsOverdue: readonly ReviewRow[];
}

export type AccessAction = 'request' | 'activate' | 'remove' | 'failed';

/** What an access action is about. */
export interface AccessActionTarget {
  readonly accessId?: string;
  readonly version?: number;
  readonly accountIdentifier?: string | null;
  /** For `request`: the relationships the person may ask for. */
  readonly relationshipIds?: readonly string[];
  readonly relationshipId?: string;
}
