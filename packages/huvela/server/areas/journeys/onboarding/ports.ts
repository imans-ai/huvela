/**
 * What the onboarding group asks of the people area, served from its composition file (the people
 * area owns the contract terms and the Movements; this group never reads their tables):
 *
 * - **Trial terms** (`serveTrialTerms`): the trial term a relationship's contract terms carry on a
 *   date (its end, and which term it is: 1, or 2 after an extension), `null` when they carry no
 *   trial end, `unknown` when the terms are not known. A Trial Review opens before each term's end;
 *   a country without a statutory trial gets one whenever the terms carry a trial end.
 * - **Trial Movements** (`serveTrialMovements`): the `contract_change` Movement HR's decision asks
 *   for: `extend` to a later end of the same trial, which the pack validates (in Brazil at most 90
 *   days and one extension), or `keep`, an indefinite term from the day after the term ends. It is
 *   drafted on the decision; the people area's own route submits and applies it, since a decision
 *   of this area does not itself authorise it.
 *
 * Each serving returns the previous one's restoration, so a test can put a fake in its place.
 */
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

export interface TrialTerm {
  readonly end: LocalDate;
  /** 1 for the first term, 2 after one extension. */
  readonly sequence: number;
}

export interface TrialTermsPort {
  trialOn(ctx: OperationContext, input: { relationshipId: Id; on: LocalDate }): Promise<TrialTerm | null | 'unknown'>;
}

export interface TrialMovementInput {
  readonly relationshipId: Id;
  readonly outcome: 'extend' | 'keep';
  readonly termEnd: LocalDate;
  /** For `extend`: the new end of the trial. */
  readonly extendTo: LocalDate | null;
}

export interface TrialMovementsPort {
  /** Drafts the `contract_change` Movement and returns its id. */
  draft(ctx: CommandContext, input: TrialMovementInput): Promise<Id>;
}

let trialTerms: TrialTermsPort | null = null;
let trialMovements: TrialMovementsPort | null = null;

export function serveTrialTerms(port: TrialTermsPort): () => void {
  const previous = trialTerms;
  trialTerms = port;
  return () => {
    trialTerms = previous;
  };
}

export function serveTrialMovements(port: TrialMovementsPort): () => void {
  const previous = trialMovements;
  trialMovements = port;
  return () => {
    trialMovements = previous;
  };
}

/** The trial term on a date; `unknown` while nobody serves the port. */
export async function trialOn(ctx: OperationContext, input: { relationshipId: Id; on: LocalDate }): Promise<TrialTerm | null | 'unknown'> {
  return trialTerms ? trialTerms.trialOn(ctx, input) : 'unknown';
}

/** The Movement port, or `null` while nobody serves it. */
export const trialMovementsPort = (): TrialMovementsPort | null => trialMovements;

export interface TrialResultEvidence {
  readonly versionId: Id;
  readonly reviewId: Id;
  readonly contested: boolean;
}

interface TrialResultsPort {
  find(ctx: OperationContext, input: { relationshipId: Id; termEnd: LocalDate; sequence: number }): Promise<TrialResultEvidence | null>;
  recordUse(ctx: CommandContext, input: { versionId: Id; caseId: Id }): Promise<void>;
}

let trialResults: TrialResultsPort | undefined;

export function serveTrialResults(port: TrialResultsPort): () => void {
  const previous = trialResults;
  trialResults = port;
  return () => {
    trialResults = previous;
  };
}

export const trialResultsPort = (): TrialResultsPort | undefined => trialResults;
