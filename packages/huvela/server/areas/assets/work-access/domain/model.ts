/**
 * The closed vocabularies of Work Access (ADR 0085) and the pure rules over them. Requested,
 * approved, activated (confirmed by a person or a provider), removal requested for an instant,
 * removal confirmed, and removal failed are separate facts: nothing says "removed" before a
 * confirmation exists, and a failed removal stays open until resolved.
 */
import { LocalDate } from '../../../../kernel/time';

export const WORK_ACCESS_STATES = ['requested', 'approved', 'active', 'removal_requested', 'removed', 'removal_failed', 'rejected', 'cancelled'] as const;
export type WorkAccessState = (typeof WORK_ACCESS_STATES)[number];

/** Who approves a request for a resource. */
export const APPROVALS = ['none', 'line_manager', 'resource_owner', 'both'] as const;
export type Approval = (typeof APPROVALS)[number];

/** Where a resource owner's own approval stands, when the resource asks for it. */
export const OWNER_APPROVALS = ['not_needed', 'pending', 'approved', 'rejected'] as const;
export type OwnerApproval = (typeof OWNER_APPROVALS)[number];

/** An Access Review: open, answered keep or remove. Overdue is computed when read. */
export const REVIEW_STATES = ['open', 'kept', 'removal_requested'] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

/** The resource kinds of the starter Catalog. */
export const STARTER_RESOURCE_KINDS = ['email', 'application', 'vpn', 'drive', 'door_group', 'card', 'other'] as const;

/** Days after which an unanswered review is overdue and goes to the Custodian. */
export const REVIEW_ESCALATION_DAYS = 14;

/** One level of a Work Resource, in ascending order. */
export interface ResourceLevel {
  readonly code: string;
  readonly label: string;
}

/** The states a step may start from. */
const FROM: Readonly<Record<'approve' | 'activate' | 'requestRemoval' | 'confirmRemoval' | 'reportFailure' | 'reject' | 'cancel', readonly WorkAccessState[]>> = {
  approve: ['requested'],
  activate: ['approved'],
  requestRemoval: ['active', 'removal_failed'],
  confirmRemoval: ['removal_requested', 'removal_failed'],
  reportFailure: ['removal_requested'],
  reject: ['requested'],
  cancel: ['requested', 'approved'],
};

export type WorkAccessStep = keyof typeof FROM;

/** Whether a step may run from a state. */
export function may(step: WorkAccessStep, state: WorkAccessState): boolean {
  return FROM[step].includes(state);
}

/** Whether a request for a resource needs the line manager's case, the resource owner's approval, both or neither. */
export function approvalsOf(approval: Approval): { readonly manager: boolean; readonly owner: boolean } {
  return { manager: approval === 'line_manager' || approval === 'both', owner: approval === 'resource_owner' || approval === 'both' };
}

/** Whether every approval a request needs is in. */
export function fullyApproved(input: { managerApproved: boolean; ownerApproval: OwnerApproval; approval: Approval }): boolean {
  const needs = approvalsOf(input.approval);
  return (!needs.manager || input.managerApproved) && (!needs.owner || input.ownerApproval === 'approved' || input.ownerApproval === 'not_needed');
}

/** The rank of a level among a resource's levels; an unknown level ranks lowest. */
export function levelRank(levels: readonly ResourceLevel[], code: string): number {
  return levels.findIndex(level => level.code === code);
}

/** Whether an open review is overdue on a date. */
export function reviewOverdue(dueOn: LocalDate, on: LocalDate): boolean {
  return LocalDate.daysBetween(dueOn, on) >= REVIEW_ESCALATION_DAYS;
}
