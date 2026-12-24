/**
 * The rules of a Filing Requirement, pure (ADR 0053): its three status axes (preparation, dispatch,
 * authority) and the terminal marks, what a revision is, and how a response moves the authority
 * axis. In the first release every revision is a Fact Notice: the facts the event needs, named
 * after the layout, for whoever files. Huvela transmits nothing.
 */

import type { DataClass } from '../../../../kernel/access';

export const PREPARATION_STATES = ['draft', 'blocked', 'ready', 'approved'] as const;
export type PreparationState = (typeof PREPARATION_STATES)[number];

export const DISPATCH_STATES = ['pending', 'dispatched'] as const;
export type DispatchState = (typeof DISPATCH_STATES)[number];

/** `acknowledged`: the processor said it was filed, with no receipt (weaker than `accepted`). */
export const AUTHORITY_STATES = ['unknown', 'processing', 'acknowledged', 'accepted', 'rejected', 'excluded'] as const;
export type AuthorityState = (typeof AUTHORITY_STATES)[number];

/** Marks that end a requirement outside the three axes. */
export const REQUIREMENT_MARKS = ['superseded', 'filed_externally', 'not_required'] as const;
export type RequirementMark = (typeof REQUIREMENT_MARKS)[number];

export const REVISION_CONTENTS = ['fact_notice', 'official_payload'] as const;
export type RevisionContent = (typeof REVISION_CONTENTS)[number];

export const REVISION_ACTIONS = ['original', 'rectification', 'exclusion'] as const;
export type RevisionAction = (typeof REVISION_ACTIONS)[number];

export const DISPATCH_CHANNELS = ['handoff', 'export', 'transmission'] as const;
export type DispatchChannel = (typeof DISPATCH_CHANNELS)[number];

/** Why a requirement cannot be made ready. */
export const BLOCKED_REASONS = ['missing_facts', 'external_history_unknown', 'stale_dataset', 'no_builder'] as const;
export type BlockedReason = (typeof BLOCKED_REASONS)[number];

/** What a person decides about a rejection. */
export const REJECTION_DISPOSITIONS = ['correct_source', 'processor_corrected', 'no_change'] as const;
export type RejectionDisposition = (typeof REJECTION_DISPOSITIONS)[number];

/** One fact of a Fact Notice: the layout's field name, the value Huvela holds, where it comes from. */
export type NoticeField = {
  readonly dataClass: DataClass;
  /** The layout's group and field (`vinculo.matricula`). */
  readonly field: string;
  /** Copy key of the field's name. */
  readonly labelKey: string;
  /** The value as text, or `null` when Huvela does not hold it. */
  readonly value: string | null;
  /** Where Huvela read it (`people.contract_terms`, `pay.base_pay`, `structure.legal_entity`). */
  readonly source: string;
  readonly required: boolean;
};

/** A Fact Notice: the event, the facts and what is missing. */
export type FactNotice = {
  readonly eventType: string;
  readonly layout: string;
  readonly fields: readonly NoticeField[];
  /** Fields the layout requires that Huvela does not hold, by field name. */
  readonly missing: readonly string[];
  /** Notes for the filer (a predecessor filed outside Huvela, a value to confirm). */
  readonly notes: readonly string[];
};

/** The preparation state of a new revision from what it lacks. */
export function preparationOf(input: { readonly missing: readonly string[]; readonly predecessorsKnown: boolean; readonly stale: boolean }): { readonly state: PreparationState; readonly blockedReason: BlockedReason | null } {
  if (input.stale) return { state: 'draft', blockedReason: 'stale_dataset' };
  if (!input.predecessorsKnown) return { state: 'blocked', blockedReason: 'external_history_unknown' };
  if (input.missing.length > 0) return { state: 'blocked', blockedReason: 'missing_facts' };
  return { state: 'ready', blockedReason: null };
}

/**
 * The authority axis after a response: a receipt accepts (or excludes, for an exclusion); the
 * processor's word without one is only `acknowledged`; a rejection is `rejected`. Acceptance is
 * never claimed without a receipt.
 */
export function authorityAfter(input: { readonly outcome: 'accepted' | 'rejected' | 'processing'; readonly receipt: string | null; readonly action: RevisionAction }): AuthorityState {
  if (input.outcome === 'rejected') return 'rejected';
  if (input.outcome === 'processing') return 'processing';
  if (!input.receipt) return 'acknowledged';
  return input.action === 'exclusion' ? 'excluded' : 'accepted';
}

/** A short, stable digest of a payload's canonical JSON (for the revision's payload hash). */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`);
  return `{${entries.join(',')}}`;
}
