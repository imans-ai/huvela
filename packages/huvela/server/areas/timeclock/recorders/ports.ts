/**
 * Ports declared by operation group `recorders` of the `timeclock` area. Re-exported by the area's
 * `ports.ts`, the file Country Packs import.
 *
 * `timeclock.recorder` is statutory: the `generic` pack never implements it, and the core then uses
 * its defaults (no classification, one built-in Recorder per Legal Entity, no formal recorder).
 * The `br` pack classifies Recorders (`managerial`, `rep_c`, `rep_a`, `rep_p`), scopes the built-in
 * Recorder to the Establishment and answers which classification a new built-in Recorder starts
 * with: always `managerial` while no Program Registration is complete (ADR 0040).
 */
import { definePort } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { ParsedRecorderFile, RecorderFileContent, RecorderFileContext, RecorderFileLayout } from '../files/ports';

/** What a classification needs before a Recorder may have it: nothing, a registered program (ADR 0040) or a collective agreement. */
export type RecorderBacking = 'program_registration' | 'collective_agreement';

/** One Recorder Classification a pack knows. */
export interface RecorderClassificationInfo {
  readonly code: string;
  /** Copy key of the label shown on every receipt, screen and file (`huvela.pack.br.timeclock.classifications.managerial`). */
  readonly labelKey: string;
  /** Whether a mark of this classification is a statutory record (never true for `managerial`). */
  readonly formal: boolean;
  /**
   * Whether choosing it needs backing the repository does not ship: a complete Program Registration
   * (`rep_p`, ADR 0040) or a confirmed Collective Agreement clause (`rep_a`). A Recorder is given
   * such a classification only when that backing is confirmed (`backing` says which).
   */
  readonly needsBacking: boolean;
  /** Which backing, when `needsBacking`. */
  readonly backing: RecorderBacking | null;
  /** Copy key of the statement a receipt of this classification carries (managerial: "not a comprovante"). */
  readonly receiptNoticeKey: string;
}

export interface RecorderPort {
  /** Whom a built-in Recorder serves: one per Establishment (Brazil) or one per Legal Entity. */
  builtinScope(on: LocalDate): 'establishment' | 'legal_entity';
  /** Every classification the pack knows. */
  classifications(on: LocalDate): readonly RecorderClassificationInfo[];
  /**
   * The classification a new built-in Recorder gets. A formal one only when the registration the
   * caller found is complete; the project ships none, so Brazil answers `managerial`.
   */
  builtinClassification(input: { readonly on: LocalDate; readonly registrationComplete: boolean }): string;
  /** Precision the pack uses for files and calculation, in seconds (Brazil: 60). Seconds are always stored. */
  precisionSeconds(on: LocalDate): number;
  /** The raw-file layouts the pack reads, newest first. */
  fileLayouts(on: LocalDate): readonly RecorderFileLayout[];
  /** Reads an external Recorder's raw file: its layout and version from the file itself, every record, and what is wrong with it. */
  parseFile(bytes: Uint8Array, context: RecorderFileContext): ParsedRecorderFile;
  /** Writes a file in a layout version the pack knows (for tests, fixtures and the demo; an imported file is always kept as received). */
  serialiseFile(content: RecorderFileContent, context: RecorderFileContext): Uint8Array;
  /** Whether the employer a file names is the Legal Entity (Brazil: the same CNPJ root). */
  sameEmployer(fileTaxId: string, legalEntityTaxId: string): boolean;
}

export const recorderPort = definePort<RecorderPort>({
  name: 'timeclock.recorder',
  statutory: true,
  labelKey: 'huvela.timeclock.recorders.port',
});

/** Which collective agreement clause is said to authorise a Recorder (a `rep_a`), and where it is used. */
export interface RecorderBackingQuestion {
  readonly legalEntityId: Id;
  readonly establishmentId: Id | null;
  readonly agreementId: Id;
  readonly clauseId: Id;
  readonly on: LocalDate;
}

/** Confirmed, with the agreement's registration (which the Recorder's files write), or why not. */
export type RecorderBackingAnswer
  = | { readonly confirmed: true; readonly reference: string | null }
    | { readonly confirmed: false; readonly reason: 'agreement_not_found' | 'agreement_not_in_force' | 'agreement_out_of_scope' | 'clause_not_found' | 'clause_not_approved' };

/**
 * The source that confirms a collective agreement clause. `timeclock` never imports `rules`, where
 * agreements live (ADR 0041), so composition registers it; without it a `rep_a` is refused.
 */
export type RecorderBackingSource = (ctx: OperationContext, question: RecorderBackingQuestion) => Promise<RecorderBackingAnswer>;

let backingSource: RecorderBackingSource | null = null;

/** A clause that would back a `rep_a` at a place: what the Recorder form offers. */
export interface RecorderBackingCandidate {
  readonly agreementId: Id;
  readonly clauseId: Id;
  /** The agreement's title and the clause's number and title, as the customer typed them. */
  readonly agreementTitle: string;
  readonly clauseLabel: string;
  readonly reference: string | null;
}

/** The clauses that would back a `rep_a` at a place on a date (approved and in force, in scope). */
export type RecorderBackingCandidates = (ctx: OperationContext, place: Omit<RecorderBackingQuestion, 'agreementId' | 'clauseId'>) => Promise<readonly RecorderBackingCandidate[]>;

let backingCandidates: RecorderBackingCandidates | null = null;

/** Registers what lists the clauses a `rep_a` may name. Returns the unregistration (the previous one comes back), for tests. */
export function registerRecorderBackingCandidates(source: RecorderBackingCandidates): () => void {
  const previous = backingCandidates;
  backingCandidates = source;
  return () => {
    if (backingCandidates === source) backingCandidates = previous;
  };
}

/** The registered candidates source, or `null`. */
export function recorderBackingCandidates(): RecorderBackingCandidates | null {
  return backingCandidates;
}

/** Registers the source that confirms a `rep_a`'s agreement clause. Returns the unregistration (the previous source comes back), for tests. */
export function registerRecorderBackingSource(source: RecorderBackingSource): () => void {
  const previous = backingSource;
  backingSource = source;
  return () => {
    if (backingSource === source) backingSource = previous;
  };
}

/** The registered source, or `null`. */
export function recorderBackingSource(): RecorderBackingSource | null {
  return backingSource;
}
