/**
 * Legal Holds and the disposal proposal (ADR 0011). Pure.
 *
 * A record is a Person's data under one processing activity at one Legal Entity, or one instance of
 * it (a Candidacy) when its owner keeps one clock per instance (ADR 0072). A Legal Hold names a
 * scope: any of a Person, a Legal Entity, an activity and an instance, and every part it names must
 * match. A hold that names nothing covers every record of the Organization (an inspection of
 * everything). A hold stops disposal for as long as it is not lifted.
 */
import type { Id } from '../../ids';
import type { LocalDate } from '../../time';
import { isDue } from './retention';

/** One instance of a record: the owner's subject (`{ kind: 'recruiting_candidacy', id }`). */
export interface InstanceKey {
  readonly kind: string;
  readonly id: Id;
}

export interface RetainedRecord {
  readonly activity: string;
  readonly legalEntityId: Id;
  readonly personId: Id;
  /** The instance the record is about; absent or `null`: the Person's record under the activity. */
  readonly instance?: InstanceKey | null;
}

export interface HoldScope {
  readonly personId: Id | null;
  readonly legalEntityId: Id | null;
  readonly activity: string | null;
  /** Absent or `null`: the hold names no instance. */
  readonly instance?: InstanceKey | null;
}

const sameInstance = (a: InstanceKey, b: InstanceKey | null | undefined): boolean => b !== null && b !== undefined && a.kind === b.kind && a.id === b.id;

/** Whether a hold covers a record: every part of its scope that is named matches. */
export function holdCovers(hold: HoldScope, record: RetainedRecord): boolean {
  return (hold.personId === null || hold.personId === record.personId)
    && (hold.legalEntityId === null || hold.legalEntityId === record.legalEntityId)
    && (hold.activity === null || hold.activity === record.activity)
    && (hold.instance === null || hold.instance === undefined || sameInstance(hold.instance, record.instance));
}

export interface Candidate<R extends RetainedRecord> {
  readonly record: R;
  /** The first day it may be disposed of; `null`: retained without end. */
  readonly due: LocalDate | null;
  /** Whether its activity has an erase handler; without one nothing could be disposed of. */
  readonly erasable: boolean;
}

export interface Proposal<R extends RetainedRecord> {
  /** Due, erasable and covered by no hold: what a disposal batch lists. */
  readonly disposable: readonly R[];
  /** Due but covered by a hold. */
  readonly held: readonly R[];
}

/** Splits the retained records due on `today` into those a batch may list and those a hold keeps. */
export function proposeFrom<R extends RetainedRecord>(candidates: readonly Candidate<R>[], holds: readonly HoldScope[], today: LocalDate): Proposal<R> {
  const disposable: R[] = [];
  const held: R[] = [];
  for (const candidate of candidates) {
    if (!candidate.erasable || !isDue(candidate.due, today)) continue;
    if (holds.some(hold => holdCovers(hold, candidate.record))) held.push(candidate.record);
    else disposable.push(candidate.record);
  }
  return { disposable, held };
}
